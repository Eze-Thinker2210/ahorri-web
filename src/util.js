// Utilidades compartidas: fechas en hora de Argentina, errores HTTP y validaciones.

export const ZONA = 'America/Argentina/Buenos_Aires';

// ---------- Fechas (siempre como texto 'YYYY-MM-DD') ----------

/** Fecha de hoy en Argentina, 'YYYY-MM-DD'. */
export function hoy() {
  // en-CA formatea como YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date());
}

/** Convierte 'YYYY-MM-DD' a Date en UTC (mediodía, para evitar saltos por zona horaria). */
function aUTC(fecha) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d, 12));
}

function aTexto(date) {
  return date.toISOString().slice(0, 10);
}

/** Suma (o resta) días a una fecha 'YYYY-MM-DD'. */
export function sumarDias(fecha, dias) {
  const d = aUTC(fecha);
  d.setUTCDate(d.getUTCDate() + dias);
  return aTexto(d);
}

/** Lunes de la semana de la fecha dada (semana de lunes a domingo). */
export function lunes(fecha = hoy()) {
  const d = aUTC(fecha);
  const dia = d.getUTCDay(); // 0 = domingo, 1 = lunes, ...
  const atras = dia === 0 ? 6 : dia - 1;
  return sumarDias(fecha, -atras);
}

// ---------- Errores ----------

/** Error con código HTTP; el manejador de errores lo responde como { error }. */
export class HttpError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

/** Envuelve un handler async para que los errores lleguen al manejador de Express. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Validaciones ----------

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const validar = {
  texto(valor, campo, { min = 1, max = 100, opcional = false } = {}) {
    const v = typeof valor === 'string' ? valor.trim() : '';
    if (!v && opcional) return '';
    if (v.length < min) throw new HttpError(400, `${campo}: mínimo ${min} caracteres.`);
    if (v.length > max) throw new HttpError(400, `${campo}: máximo ${max} caracteres.`);
    return v;
  },

  email(valor) {
    const v = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
    if (!RE_EMAIL.test(v) || v.length > 120) throw new HttpError(400, 'Email inválido.');
    return v;
  },

  password(valor) {
    if (typeof valor !== 'string' || valor.length < 8 || valor.length > 72) {
      throw new HttpError(400, 'La contraseña debe tener entre 8 y 72 caracteres.');
    }
    return valor;
  },

  monto(valor, campo = 'Monto') {
    const n = Number(valor);
    if (!Number.isFinite(n) || n <= 0 || n > 100_000_000) {
      throw new HttpError(400, `${campo}: debe ser un número mayor a 0.`);
    }
    return Math.round(n * 100) / 100;
  },

  fecha(valor, campo = 'Fecha', { opcional = false } = {}) {
    if (!valor && opcional) return null;
    if (typeof valor !== 'string' || !RE_FECHA.test(valor) || isNaN(aUTC(valor))) {
      throw new HttpError(400, `${campo}: formato esperado AAAA-MM-DD.`);
    }
    return valor;
  },

  id(valor, campo = 'ID') {
    const n = Number(valor);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${campo} inválido.`);
    return n;
  },

  color(valor) {
    if (typeof valor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(valor)) {
      throw new HttpError(400, 'Color inválido (formato #RRGGBB).');
    }
    return valor.toLowerCase();
  },
};
