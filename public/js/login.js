// Login / registro: pestañas, validación en el cliente y acceso demo.
// La validación real (y el rol) la hace el servidor; acá solo se ayuda al usuario.

import { api, $, $$ } from './common.js';

const DEMO = {
  usuario: { email: 'demo@ahorri.app', password: 'Demo1234!' },
  admin: { email: 'admin@ahorri.app', password: 'Admin1234!' },
};

const formLogin = $('#form-login');
const formRegistro = $('#form-registro');
const tabs = $$('[role="tab"]');

// ---------- Pestañas (accesibles con teclado: ← →) ----------

function activarTab(tab) {
  const esRegistro = tab.id === 'tab-registro';
  for (const t of tabs) {
    const activa = t === tab;
    t.setAttribute('aria-selected', String(activa));
    t.tabIndex = activa ? 0 : -1;
  }
  $('#panel-login').hidden = esRegistro;
  $('#panel-registro').hidden = !esRegistro;
  $('#titulo-acceso').textContent = esRegistro ? 'Creá tu cuenta' : 'Te damos la bienvenida';
  $('#sub-acceso').textContent = esRegistro
    ? 'Es gratis y tarda menos de un minuto.'
    : 'Ingresá para ver tu semana.';
  (esRegistro ? $('#reg-nombre') : $('#login-email')).focus();
}

for (const tab of tabs) {
  tab.addEventListener('click', () => activarTab(tab));
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabs.indexOf(tab);
    const siguiente = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    activarTab(siguiente);
    siguiente.focus();
  });
}

// ---------- Helpers de error ----------

function mostrarError(contenedor, mensaje) {
  contenedor.textContent = mensaje;
  contenedor.hidden = !mensaje;
}

function marcarInvalido(input, invalido) {
  input.setAttribute('aria-invalid', String(invalido));
}

// Al escribir, se limpia la marca de error del campo
for (const input of $$('input')) {
  input.addEventListener('input', () => marcarInvalido(input, false));
}

async function enviar(form, url, body, errorEl) {
  const boton = form.querySelector('[type="submit"]');
  const textoOriginal = boton.textContent;
  boton.disabled = true;
  boton.textContent = 'Un momento…';
  mostrarError(errorEl, '');
  try {
    const { redirect } = await api('POST', url, body);
    window.location.href = redirect; // el servidor decide la página según el rol
  } catch (err) {
    mostrarError(errorEl, err.message);
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

// ---------- Login ----------

formLogin.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = $('#login-email');
  const password = $('#login-password');
  const vacios = [email, password].filter((i) => !i.value.trim());
  vacios.forEach((i) => marcarInvalido(i, true));
  if (vacios.length) {
    mostrarError($('#login-error'), 'Completá email y contraseña.');
    vacios[0].focus();
    return;
  }
  enviar(formLogin, '/api/auth/login', { email: email.value, password: password.value }, $('#login-error'));
});

// ---------- Registro ----------

formRegistro.addEventListener('submit', (e) => {
  e.preventDefault();
  const nombre = $('#reg-nombre');
  const email = $('#reg-email');
  const password = $('#reg-password');
  const confirmar = $('#reg-confirmar');
  const errorEl = $('#registro-error');

  let mensaje = '';
  let campo = null;
  if (nombre.value.trim().length < 2) [mensaje, campo] = ['Ingresá tu nombre (mínimo 2 letras).', nombre];
  else if (!email.checkValidity() || !email.value) [mensaje, campo] = ['Ingresá un email válido.', email];
  else if (password.value.length < 8) [mensaje, campo] = ['La contraseña debe tener al menos 8 caracteres.', password];
  else if (password.value !== confirmar.value) [mensaje, campo] = ['Las contraseñas no coinciden.', confirmar];

  if (campo) {
    marcarInvalido(campo, true);
    mostrarError(errorEl, mensaje);
    campo.focus();
    return;
  }
  enviar(
    formRegistro,
    '/api/auth/registro',
    { nombre: nombre.value, email: email.value, password: password.value },
    errorEl,
  );
});

// ---------- Acceso demo ----------

for (const boton of $$('[data-demo]')) {
  boton.addEventListener('click', () => {
    const { email, password } = DEMO[boton.dataset.demo];
    activarTab($('#tab-login'));
    $('#login-email').value = email;
    $('#login-password').value = password;
    formLogin.requestSubmit();
  });
}
