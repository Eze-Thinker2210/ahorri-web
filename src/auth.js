// Autenticación y autorización.
// - Contraseñas con bcrypt (nunca se guardan en texto plano).
// - Sesión: JWT firmado dentro de una cookie httpOnly (el JS del navegador no la puede leer).
// - En CADA request se revalida el usuario contra la base: si lo desactivan o le cambian
//   el rol, la sesión vieja deja de valer al instante.

import jwt from 'jsonwebtoken';
import { JWT_SECRET, IS_PROD } from './config.js';
import { uno } from './db.js';
import { HttpError } from './util.js';

export const COOKIE = 'ahorri_sesion';
const DURACION_MS = 8 * 60 * 60 * 1000; // 8 horas

/** Página de inicio según el rol. */
export const inicioPorRol = (rol) => (rol === 'admin' ? '/admin' : '/app');

/** Datos públicos del usuario (lo que se le manda al front). */
export function publico(u) {
  return {
    id: u.id,
    nombre: u.nombre,
    email: u.email,
    rol: u.rol,
    presupuesto_semanal: u.presupuesto_semanal,
  };
}

/** Firma el JWT y lo guarda en la cookie. */
export function iniciarSesion(res, usuario) {
  const token = jwt.sign({ sub: usuario.id, rol: usuario.rol }, JWT_SECRET, {
    expiresIn: DURACION_MS / 1000,
  });
  res.cookie(COOKIE, token, {
    httpOnly: true, // no accesible desde document.cookie
    sameSite: 'lax', // mitiga CSRF
    secure: IS_PROD, // solo HTTPS en producción
    maxAge: DURACION_MS,
    path: '/',
  });
}

export function cerrarSesion(res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: IS_PROD, path: '/' });
}

/** Lee la cookie, verifica el JWT y trae el usuario actualizado de la base. Devuelve null si no hay sesión válida. */
export async function leerSesion(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return null; // vencido o adulterado
  }
  const usuario = await uno(
    `SELECT u.id, u.nombre, u.email, u.activo, u.presupuesto_semanal, r.nombre AS rol
       FROM usuarios u JOIN roles r ON r.id = u.rol_id
      WHERE u.id = $1`,
    [payload.sub],
  );
  if (!usuario || !usuario.activo) return null;
  return usuario;
}

// ---------- Middlewares ----------

/** API: exige sesión válida. Deja el usuario en req.usuario. */
export async function requiereLogin(req, res, next) {
  try {
    const usuario = await leerSesion(req);
    if (!usuario) {
      cerrarSesion(res);
      throw new HttpError(401, 'Sesión inválida o vencida. Volvé a iniciar sesión.');
    }
    req.usuario = usuario;
    next();
  } catch (err) {
    next(err);
  }
}

/** API: exige sesión y que el rol esté entre los permitidos. Ej: requiereRol('admin') */
export function requiereRol(...roles) {
  return (req, res, next) =>
    requiereLogin(req, res, (err) => {
      if (err) return next(err);
      if (!roles.includes(req.usuario.rol)) {
        return next(new HttpError(403, 'No tenés permisos para esta acción.'));
      }
      next();
    });
}

/** Páginas HTML: sin sesión → al login; con otro rol → a su propia página. */
export function protegerPagina(rol) {
  return async (req, res, next) => {
    try {
      const usuario = await leerSesion(req);
      if (!usuario) {
        cerrarSesion(res);
        return res.redirect('/');
      }
      if (usuario.rol !== rol) return res.redirect(inicioPorRol(usuario.rol));
      req.usuario = usuario;
      next();
    } catch (err) {
      next(err);
    }
  };
}

// ---------- Límite de intentos de login ----------

const intentos = new Map(); // ip → { cuenta, vence }
const MAX_INTENTOS = 10;
const VENTANA_MS = 15 * 60 * 1000;

/** Cuenta los intentos FALLIDOS por IP: 10 cada 15 minutos. */
export const limiteLogin = {
  verificar(ip) {
    const r = intentos.get(ip);
    if (r && r.vence > Date.now() && r.cuenta >= MAX_INTENTOS) {
      const min = Math.ceil((r.vence - Date.now()) / 60000);
      throw new HttpError(429, `Demasiados intentos fallidos. Probá de nuevo en ${min} min.`);
    }
  },
  fallo(ip) {
    const r = intentos.get(ip);
    if (!r || r.vence <= Date.now()) intentos.set(ip, { cuenta: 1, vence: Date.now() + VENTANA_MS });
    else r.cuenta++;
  },
  exito(ip) {
    intentos.delete(ip);
  },
};
