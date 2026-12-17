// Panel de administración: estadísticas globales, CRUD de usuarios y CRUD de categorías.
// Todo lo que se hace acá lo vuelve a validar el servidor (rol admin en cada request).

import {
  api, $, $$, el, pesos, numero, fechaCorta, iniciales, toast, confirmar,
  cerrarAlClickFuera, sombraAlScrollear, salir,
} from './common.js';

const estado = {
  yo: null, // admin logueado
  usuarios: [],
  categorias: [],
  editandoUsuario: null, // null = alta
  editandoCategoria: null,
};

const ICONOS_SUGERIDOS = ['☕', '🛵', '🚌', '🍫', '📺', '🛍️', '🍻', '🏋️', '🎮', '💊', '🐶', '📚', '🚕', '🍔', '🎬', '💸'];

// =========================================================
// ESTADÍSTICAS
// =========================================================

async function cargarStats() {
  const s = await api('GET', '/api/admin/stats');
  for (const nodo of $$('.cargando')) nodo.classList.remove('cargando');

  $('#hero-semana').textContent = pesos(s.monto_semana);
  $('#hero-detalle').textContent = `gastados por todos los usuarios esta semana (${fechaCorta(s.semana.inicio)} al ${fechaCorta(s.semana.fin)})`;

  $('#kpi-usuarios').textContent = numero(s.usuarios);
  $('#kpi-activos').textContent = `${s.activos} activos · ${s.usuarios - s.activos} desactivados`;
  $('#kpi-gastos').textContent = numero(s.gastos);
  $('#kpi-monto').textContent = pesos(s.monto_total);
  $('#kpi-categorias').textContent = numero(s.categorias);
  const top = s.porCategoria[0];
  $('#kpi-top').textContent = top && top.total > 0 ? `Más gastada: ${top.icono} ${top.nombre}` : 'Sin gastos todavía';

  // Barras horizontales por categoría
  const maximo = Math.max(...s.porCategoria.map((c) => c.total), 1);
  $('#barras-categorias').replaceChildren(...s.porCategoria.map((c) => {
    const pct = s.monto_total > 0 ? Math.round((c.total / s.monto_total) * 100) : 0;
    return el('li', { 'aria-label': `${c.nombre}: ${pesos(c.total)}, ${pct} %, ${c.cantidad} gastos` },
      el('span', { class: 'barra-h-nombre', 'aria-hidden': 'true' }, `${c.icono} ${c.nombre}`),
      el('span', { class: 'barra-h-pista', 'aria-hidden': 'true' },
        el('span', { class: 'barra-h-relleno', style: { width: `${(c.total / maximo) * 100}%`, background: c.color } }),
      ),
      el('span', { class: 'barra-h-valor', 'aria-hidden': 'true' }, `${pesos(c.total)}`, el('small', {}, ` · ${pct} %`)),
    );
  }));
}

// =========================================================
// PESTAÑAS
// =========================================================

const tabs = $$('.tabs-gestion [role="tab"]');

function activarTab(tab) {
  for (const t of tabs) {
    const activa = t === tab;
    t.setAttribute('aria-selected', String(activa));
    t.tabIndex = activa ? 0 : -1;
    $(`#${t.getAttribute('aria-controls')}`).hidden = !activa;
  }
}

for (const tab of tabs) {
  tab.addEventListener('click', () => activarTab(tab));
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const otra = tabs[(tabs.indexOf(tab) + 1) % tabs.length];
    activarTab(otra);
    otra.focus();
  });
}

// =========================================================
// USUARIOS
// =========================================================

async function cargarUsuarios() {
  const { usuarios } = await api('GET', '/api/admin/usuarios');
  estado.usuarios = usuarios;
  renderUsuarios();
}

function renderUsuarios() {
  const texto = $('#buscar-usuario').value.trim().toLowerCase();
  const rol = $('#filtro-rol').value;
  const lista = estado.usuarios.filter((u) =>
    (!rol || u.rol === rol) &&
    (!texto || u.nombre.toLowerCase().includes(texto) || u.email.toLowerCase().includes(texto)));

  $('#cuerpo-usuarios').replaceChildren(...lista.map(filaUsuario));
  $('#usuarios-vacio').hidden = lista.length > 0;
  $('#tabla-usuarios').hidden = lista.length === 0;
}

function filaUsuario(u) {
  const soyYo = u.id === estado.yo.id;
  return el('tr', { class: u.activo ? '' : 'inactivo' },
    el('td', { 'data-label': 'Usuario' },
      el('span', { class: 'persona' },
        el('span', { class: 'avatar avatar-claro', 'aria-hidden': 'true' }, iniciales(u.nombre)),
        el('span', {},
          el('strong', {}, u.nombre, soyYo ? el('span', { class: 'chip-vos' }, 'vos') : null),
          el('small', {}, u.email),
        ),
      ),
    ),
    el('td', { 'data-label': 'Rol' },
      el('span', { class: `chip-estado ${u.rol === 'admin' ? 'rol-admin' : 'rol-usuario'}` }, u.rol === 'admin' ? '🛡️ Admin' : '👤 Usuario'),
    ),
    el('td', { 'data-label': 'Estado' },
      el('span', { class: `chip-estado ${u.activo ? 'activo' : 'desactivado'}` }, u.activo ? 'Activo' : 'Desactivado'),
    ),
    el('td', { 'data-label': 'Presupuesto', class: 'num' }, u.rol === 'admin' ? '—' : pesos(u.presupuesto_semanal)),
    el('td', { 'data-label': 'Gastos', class: 'num' },
      u.cantidad_gastos ? `${numero(u.cantidad_gastos)} · ${pesos(u.total_gastado)}` : '—'),
    el('td', { 'data-label': 'Alta' }, new Date(u.creado_en).toLocaleDateString('es-AR')),
    el('td', { class: 'acciones' },
      el('button', {
        class: 'icono-btn', type: 'button', title: 'Editar', 'aria-label': `Editar a ${u.nombre}`,
        onclick: () => abrirModalUsuario(u),
      }, '✏️'),
      el('button', {
        class: 'icono-btn', type: 'button',
        title: soyYo ? 'No podés desactivar tu propia cuenta' : u.activo ? 'Desactivar' : 'Activar',
        'aria-label': `${u.activo ? 'Desactivar' : 'Activar'} a ${u.nombre}`,
        disabled: soyYo,
        onclick: () => alternarActivo(u),
      }, u.activo ? '⏸️' : '▶️'),
      el('button', {
        class: 'icono-btn peligro', type: 'button',
        title: soyYo ? 'No podés eliminar tu propia cuenta' : 'Eliminar',
        'aria-label': `Eliminar a ${u.nombre}`,
        disabled: soyYo,
        onclick: () => eliminarUsuario(u),
      }, '🗑️'),
    ),
  );
}

$('#buscar-usuario').addEventListener('input', renderUsuarios);
$('#filtro-rol').addEventListener('change', renderUsuarios);

// ----- Modal usuario -----
const modalUsuario = $('#modal-usuario');
const formUsuario = $('#form-usuario');

function abrirModalUsuario(u = null) {
  estado.editandoUsuario = u;
  formUsuario.reset();
  mostrarErrorForm($('#usuario-error'), '');
  const soyYo = u?.id === estado.yo.id;

  $('#modal-usuario-titulo').textContent = u ? `Editar a ${u.nombre}` : 'Nuevo usuario';
  $('#usuario-guardar').textContent = u ? 'Guardar cambios' : 'Crear usuario';
  $('#usuario-nombre').value = u?.nombre ?? '';
  $('#usuario-email').value = u?.email ?? '';
  $('#usuario-rol').value = u?.rol ?? 'usuario';
  $('#usuario-presupuesto').value = u?.presupuesto_semanal ?? 40000;
  $('#usuario-activo').checked = u?.activo ?? true;

  // Contraseña: obligatoria al crear, opcional al editar (reset)
  $('#usuario-password-label').textContent = u ? 'Nueva contraseña (opcional)' : 'Contraseña';
  $('#usuario-password-ayuda').textContent = u
    ? 'Dejala vacía para no cambiarla. Mínimo 8 caracteres.'
    : 'Mínimo 8 caracteres.';

  // El admin no puede quitarse el rol ni desactivarse (el servidor también lo bloquea)
  $('#usuario-rol').disabled = soyYo;
  $('#usuario-activo').disabled = soyYo;

  modalUsuario.showModal();
  $('#usuario-nombre').focus();
}

formUsuario.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = $('#usuario-error');
  const u = estado.editandoUsuario;
  const nombre = $('#usuario-nombre');
  const email = $('#usuario-email');
  const password = $('#usuario-password');

  let mensaje = '';
  let campo = null;
  if (nombre.value.trim().length < 2) [mensaje, campo] = ['El nombre debe tener al menos 2 caracteres.', nombre];
  else if (!email.value || !email.checkValidity()) [mensaje, campo] = ['Ingresá un email válido.', email];
  else if (!u && password.value.length < 8) [mensaje, campo] = ['La contraseña debe tener al menos 8 caracteres.', password];
  else if (u && password.value && password.value.length < 8) [mensaje, campo] = ['La nueva contraseña debe tener al menos 8 caracteres.', password];
  if (campo) {
    campo.setAttribute('aria-invalid', 'true');
    campo.focus();
    return mostrarErrorForm(errorEl, mensaje);
  }

  const body = {
    nombre: nombre.value,
    email: email.value,
    rol: $('#usuario-rol').value,
    activo: $('#usuario-activo').checked,
    presupuesto_semanal: Number($('#usuario-presupuesto').value) || undefined,
  };
  if (password.value) body.password = password.value;

  const boton = $('#usuario-guardar');
  boton.disabled = true;
  try {
    if (u) {
      await api('PUT', `/api/admin/usuarios/${u.id}`, body);
      toast(`Usuario ${body.nombre} actualizado${body.password ? ' (contraseña cambiada)' : ''}`);
    } else {
      await api('POST', '/api/admin/usuarios', body);
      toast(`Usuario ${body.nombre} creado`);
    }
    modalUsuario.close();
    await refrescar();
  } catch (err) {
    mostrarErrorForm(errorEl, err.message);
  } finally {
    boton.disabled = false;
  }
});

async function alternarActivo(u) {
  if (u.activo) {
    const ok = await confirmar({
      titulo: `¿Desactivar a ${u.nombre}?`,
      mensaje: 'No va a poder iniciar sesión y, si tiene una sesión abierta, se le cierra en su próxima acción. Sus gastos se conservan.',
      aceptar: 'Desactivar',
    });
    if (!ok) return;
  }
  try {
    await api('PUT', `/api/admin/usuarios/${u.id}`, { activo: !u.activo });
    toast(`${u.nombre} ${u.activo ? 'desactivado' : 'activado'}`);
    await refrescar();
  } catch (err) {
    mostrarError(err);
  }
}

async function eliminarUsuario(u) {
  const ok = await confirmar({
    titulo: `¿Eliminar a ${u.nombre}?`,
    mensaje: u.cantidad_gastos
      ? `También se van a borrar sus ${u.cantidad_gastos} gastos (ON DELETE CASCADE). Esta acción no se puede deshacer.`
      : 'Esta acción no se puede deshacer.',
  });
  if (!ok) return;
  try {
    await api('DELETE', `/api/admin/usuarios/${u.id}`);
    toast(`Usuario ${u.nombre} eliminado`);
    await refrescar();
  } catch (err) {
    mostrarError(err);
  }
}

$('#btn-nuevo-usuario').addEventListener('click', () => abrirModalUsuario());

// =========================================================
// CATEGORÍAS
// =========================================================

async function cargarCategorias() {
  const { categorias } = await api('GET', '/api/admin/categorias');
  estado.categorias = categorias;
  $('#cuerpo-categorias').replaceChildren(...categorias.map(filaCategoria));
}

function filaCategoria(c) {
  const enUso = c.cantidad_gastos > 0;
  return el('tr', {},
    el('td', { 'data-label': 'Categoría' },
      el('span', { class: 'chip-cat' },
        el('span', { class: 'emoji', style: { '--cat': c.color }, 'aria-hidden': 'true' }, c.icono),
        c.nombre,
      ),
    ),
    el('td', { 'data-label': 'Color' },
      el('span', { class: 'muestra-color' },
        el('span', { style: { background: c.color }, 'aria-hidden': 'true' }),
        el('code', {}, c.color),
      ),
    ),
    el('td', { 'data-label': 'Gastos', class: 'num' }, numero(c.cantidad_gastos)),
    el('td', { class: 'acciones' },
      el('button', {
        class: 'icono-btn', type: 'button', title: 'Editar', 'aria-label': `Editar ${c.nombre}`,
        onclick: () => abrirModalCategoria(c),
      }, '✏️'),
      el('button', {
        class: 'icono-btn peligro', type: 'button',
        title: enUso ? `Tiene ${c.cantidad_gastos} gastos: no se puede eliminar` : 'Eliminar',
        'aria-label': `Eliminar ${c.nombre}`,
        onclick: () => eliminarCategoria(c),
      }, '🗑️'),
    ),
  );
}

// ----- Modal categoría -----
const modalCategoria = $('#modal-categoria');
const formCategoria = $('#form-categoria');

function actualizarPreview() {
  const preview = $('#categoria-preview');
  const [emoji, nombre] = preview.children;
  emoji.textContent = $('#categoria-icono').value.trim() || '💸';
  emoji.style.setProperty('--cat', $('#categoria-color').value);
  nombre.textContent = $('#categoria-nombre').value.trim() || 'Nombre';
}

for (const id of ['#categoria-nombre', '#categoria-icono', '#categoria-color']) {
  $(id).addEventListener('input', actualizarPreview);
}

$('#sugerencias-icono').replaceChildren(...ICONOS_SUGERIDOS.map((icono) =>
  el('button', {
    type: 'button', class: 'sugerencia', 'aria-label': `Usar ${icono}`,
    onclick: () => {
      $('#categoria-icono').value = icono;
      actualizarPreview();
    },
  }, icono),
));

function abrirModalCategoria(c = null) {
  estado.editandoCategoria = c;
  formCategoria.reset();
  mostrarErrorForm($('#categoria-error'), '');
  $('#modal-categoria-titulo').textContent = c ? `Editar ${c.nombre}` : 'Nueva categoría';
  $('#categoria-guardar').textContent = c ? 'Guardar cambios' : 'Crear categoría';
  $('#categoria-nombre').value = c?.nombre ?? '';
  $('#categoria-icono').value = c?.icono ?? '💸';
  $('#categoria-color').value = c?.color ?? '#6719d1';
  actualizarPreview();
  modalCategoria.showModal();
  $('#categoria-nombre').focus();
}

formCategoria.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = $('#categoria-error');
  const c = estado.editandoCategoria;
  const nombre = $('#categoria-nombre');
  const icono = $('#categoria-icono');

  if (nombre.value.trim().length < 2) {
    nombre.setAttribute('aria-invalid', 'true');
    nombre.focus();
    return mostrarErrorForm(errorEl, 'El nombre debe tener al menos 2 caracteres.');
  }
  if (!icono.value.trim()) {
    icono.setAttribute('aria-invalid', 'true');
    icono.focus();
    return mostrarErrorForm(errorEl, 'Elegí un ícono.');
  }

  const body = { nombre: nombre.value, icono: icono.value.trim(), color: $('#categoria-color').value };
  const boton = $('#categoria-guardar');
  boton.disabled = true;
  try {
    if (c) {
      await api('PUT', `/api/admin/categorias/${c.id}`, body);
      toast(`Categoría ${body.nombre} actualizada`);
    } else {
      await api('POST', '/api/admin/categorias', body);
      toast(`Categoría ${body.nombre} creada`);
    }
    modalCategoria.close();
    await refrescar();
  } catch (err) {
    mostrarErrorForm(errorEl, err.message);
  } finally {
    boton.disabled = false;
  }
});

async function eliminarCategoria(c) {
  const ok = await confirmar({
    titulo: `¿Eliminar la categoría ${c.nombre}?`,
    mensaje: c.cantidad_gastos
      ? `Tiene ${c.cantidad_gastos} gastos asociados. El servidor no va a permitir borrarla (ON DELETE RESTRICT).`
      : 'Esta acción no se puede deshacer.',
  });
  if (!ok) return;
  try {
    await api('DELETE', `/api/admin/categorias/${c.id}`);
    toast(`Categoría ${c.nombre} eliminada`);
    await refrescar();
  } catch (err) {
    mostrarError(err); // 409 si tiene gastos
  }
}

$('#btn-nueva-categoria').addEventListener('click', () => abrirModalCategoria());

// =========================================================
// GENERAL
// =========================================================

for (const dialogo of [modalUsuario, modalCategoria]) {
  cerrarAlClickFuera(dialogo);
  for (const b of $$('[data-cerrar]', dialogo)) b.addEventListener('click', () => dialogo.close());
  for (const input of $$('input', dialogo)) input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
}

function mostrarErrorForm(nodo, mensaje) {
  nodo.textContent = mensaje;
  nodo.hidden = !mensaje;
}

function mostrarError(err) {
  if (err.redirigiendo) return;
  console.error(err);
  toast(err.message || 'Ocurrió un error', 'error');
}

async function refrescar() {
  await Promise.all([cargarStats(), cargarUsuarios(), cargarCategorias()]);
}

$('#btn-salir').addEventListener('click', salir);
sombraAlScrollear($('#topbar'));

async function iniciar() {
  try {
    const { usuario } = await api('GET', '/api/auth/me');
    estado.yo = usuario;
    $('#nombre-usuario').textContent = usuario.nombre;
    $('#avatar').textContent = iniciales(usuario.nombre);
    $('#saludo').textContent = `Hola, ${usuario.nombre.split(' ')[0]} 👋`;
    await refrescar();
  } catch (err) {
    mostrarError(err);
  }
}

iniciar();
