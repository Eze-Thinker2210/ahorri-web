// Funciones compartidas por todas las páginas: API, DOM, toasts, modales y formatos.

// ---------- API (fetch) ----------

/**
 * Llama a la API del servidor. La cookie de sesión viaja sola (httpOnly, mismo origen).
 * Si el servidor responde con error, lanza un Error con el mensaje de { error }.
 */
export async function api(metodo, url, body) {
  const opciones = { method: metodo, headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(body);
  }

  let respuesta;
  try {
    respuesta = await fetch(url, opciones);
  } catch {
    throw new Error('No se pudo conectar con el servidor.');
  }

  const datos = await respuesta.json().catch(() => ({}));

  // Sesión vencida o usuario desactivado: volver al login
  if (respuesta.status === 401 && !url.startsWith('/api/auth/login')) {
    window.location.href = '/';
    const err = new Error(datos.error || 'Sesión vencida.');
    err.redirigiendo = true; // no mostrar aviso: la página ya se está yendo al login
    throw err;
  }
  if (!respuesta.ok) {
    const err = new Error(datos.error || `Error ${respuesta.status}`);
    err.status = respuesta.status;
    throw err;
  }
  return datos;
}

// ---------- DOM ----------

export const $ = (selector, raiz = document) => raiz.querySelector(selector);
export const $$ = (selector, raiz = document) => [...raiz.querySelectorAll(selector)];

/**
 * Crea un elemento: el('td', { class: 'num' }, '$ 100').
 * Usa textContent (no innerHTML), así un texto escrito por el usuario nunca se ejecuta como HTML.
 */
export function el(tag, atributos = {}, ...hijos) {
  const nodo = document.createElement(tag);
  for (const [clave, valor] of Object.entries(atributos)) {
    if (valor === false || valor === null || valor === undefined) continue;
    if (clave === 'class') nodo.className = valor;
    else if (clave === 'style' && typeof valor === 'object') {
      for (const [prop, v] of Object.entries(valor)) {
        if (prop.startsWith('--')) nodo.style.setProperty(prop, v); // variables CSS
        else nodo.style[prop] = v;
      }
    }
    else if (clave.startsWith('on') && typeof valor === 'function') nodo.addEventListener(clave.slice(2), valor);
    else if (clave === 'dataset') Object.assign(nodo.dataset, valor);
    else nodo.setAttribute(clave, valor === true ? '' : valor);
  }
  for (const hijo of hijos.flat()) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    nodo.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
  }
  return nodo;
}

// ---------- Formatos ----------

const fmtPesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const fmtPesosDec = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 });
const fmtUsd = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** $ 12.345 (sin decimales si es entero) */
export const pesos = (n) => (Number.isInteger(Math.round(n * 100) / 100) ? fmtPesos : fmtPesosDec).format(n);
export const usd = (n) => `US$ ${fmtUsd.format(n)}`;
export const numero = (n) => new Intl.NumberFormat('es-AR').format(n);

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 'AAAA-MM-DD' → Date a mediodía (evita corrimientos por zona horaria) */
const aFecha = (s) => new Date(`${s}T12:00:00`);

/** '2026-12-16' → '16/12/2026' */
export const fechaCorta = (s) => s.split('-').reverse().join('/');
/** '2026-12-16' → '16 dic' */
export const fechaDiaMes = (s) => `${Number(s.slice(8, 10))} ${MESES[Number(s.slice(5, 7)) - 1]}`;
/** '2026-12-16' → 'Mié' */
export const diaSemana = (s) => DIAS[aFecha(s).getDay()];

/** Hoy en Argentina, 'AAAA-MM-DD' */
export const hoyAR = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

/** Suma días a 'AAAA-MM-DD' */
export function sumarDias(s, n) {
  const d = aFecha(s);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
}

export const iniciales = (nombre = '') =>
  nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';

// ---------- Toasts (feedback, con aria-live) ----------

export function toast(mensaje, tipo = 'ok') {
  let contenedor = $('#toasts');
  if (!contenedor) {
    contenedor = el('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite', role: 'status' });
    document.body.append(contenedor);
  }
  const icono = tipo === 'error' ? '⚠️' : tipo === 'ok' ? '✅' : 'ℹ️';
  const t = el('div', { class: `toast ${tipo}` }, el('span', { 'aria-hidden': 'true' }, icono), mensaje);
  contenedor.append(t);
  setTimeout(() => {
    t.classList.add('saliendo');
    setTimeout(() => t.remove(), 300);
  }, tipo === 'error' ? 5000 : 3200);
}

// ---------- Modal de confirmación (prevención de errores) ----------

/** Abre un <dialog> de confirmación. Devuelve una Promise<boolean>. */
export function confirmar({ titulo = '¿Estás seguro?', mensaje = '', aceptar = 'Eliminar', peligro = true } = {}) {
  return new Promise((resolve) => {
    const dialogo = el('dialog', { 'aria-labelledby': 'confirmar-titulo' },
      el('form', { method: 'dialog', class: 'modal-form' },
        el('h2', { id: 'confirmar-titulo' }, titulo),
        el('p', { class: 'confirmar-texto' }, mensaje),
        el('div', { class: 'modal-acciones' },
          el('button', { class: 'btn btn-secundario', value: 'no', autofocus: true }, 'Cancelar'),
          el('button', { class: `btn ${peligro ? 'btn-peligro' : 'btn-primario'}`, value: 'si' }, aceptar),
        ),
      ),
    );
    document.body.append(dialogo);
    dialogo.addEventListener('close', () => {
      resolve(dialogo.returnValue === 'si');
      dialogo.remove();
    });
    // Click fuera del cuadro = cancelar
    dialogo.addEventListener('click', (e) => {
      if (e.target === dialogo) dialogo.close('no');
    });
    dialogo.showModal();
  });
}

/** Cierra un <dialog> al hacer click en el fondo oscuro. */
export function cerrarAlClickFuera(dialogo) {
  dialogo.addEventListener('mousedown', (e) => {
    if (e.target === dialogo) dialogo.close();
  });
}

/** Deshabilita un botón mientras corre una promesa (evita doble envío). */
export async function conCarga(boton, fn) {
  const texto = boton.textContent;
  boton.disabled = true;
  boton.setAttribute('aria-busy', 'true');
  try {
    return await fn();
  } finally {
    boton.disabled = false;
    boton.removeAttribute('aria-busy');
    boton.textContent = texto;
  }
}

/** Sombra en la barra superior al scrollear. */
export function sombraAlScrollear(barra) {
  const actualizar = () => barra.classList.toggle('con-sombra', window.scrollY > 8);
  window.addEventListener('scroll', actualizar, { passive: true });
  actualizar();
}

/** Cerrar sesión. */
export async function salir() {
  try {
    await api('POST', '/api/auth/logout');
  } finally {
    window.location.href = '/';
  }
}
