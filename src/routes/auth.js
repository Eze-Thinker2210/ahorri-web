// /api/auth → login, registro, logout y datos del usuario actual.

import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, uno } from '../db.js';
import { ah, HttpError, validar } from '../util.js';
import {
  iniciarSesion, cerrarSesion, requiereLogin, limiteLogin, publico, inicioPorRol,
} from '../auth.js';

const router = Router();

// Hash ficticio: si el email no existe igual se compara, así la respuesta tarda lo mismo
// y no se puede averiguar qué emails están registrados midiendo el tiempo.
const HASH_FICTICIO = bcrypt.hashSync('contraseña-que-no-existe', 10);

router.post('/login', ah(async (req, res) => {
  const ip = req.ip;
  limiteLogin.verificar(ip);

  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) throw new HttpError(400, 'Completá email y contraseña.');

  const usuario = await uno(
    `SELECT u.id, u.nombre, u.email, u.password_hash, u.activo, u.presupuesto_semanal, r.nombre AS rol
       FROM usuarios u JOIN roles r ON r.id = u.rol_id
      WHERE u.email = $1`,
    [email],
  );
  const ok = await bcrypt.compare(password, usuario?.password_hash ?? HASH_FICTICIO);
  if (!usuario || !ok) {
    limiteLogin.fallo(ip);
    throw new HttpError(401, 'Email o contraseña incorrectos.');
  }
  if (!usuario.activo) {
    throw new HttpError(403, 'Tu cuenta está desactivada. Contactá al administrador.');
  }

  limiteLogin.exito(ip);
  iniciarSesion(res, usuario);
  res.json({ usuario: publico(usuario), redirect: inicioPorRol(usuario.rol) });
}));

router.post('/registro', ah(async (req, res) => {
  const nombre = validar.texto(req.body?.nombre, 'Nombre', { min: 2, max: 80 });
  const email = validar.email(req.body?.email);
  const password = validar.password(req.body?.password);

  const existe = await uno('SELECT 1 FROM usuarios WHERE email = $1', [email]);
  if (existe) throw new HttpError(409, 'Ya existe una cuenta con ese email.');

  // El registro público SIEMPRE crea rol "usuario": el rol no se toma del body.
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol_id)
     VALUES ($1, $2, $3, (SELECT id FROM roles WHERE nombre = 'usuario'))
     RETURNING id, nombre, email, presupuesto_semanal`,
    [nombre, email, hash],
  );
  const usuario = { ...rows[0], rol: 'usuario' };

  iniciarSesion(res, usuario);
  res.status(201).json({ usuario: publico(usuario), redirect: inicioPorRol('usuario') });
}));

router.post('/logout', (req, res) => {
  cerrarSesion(res);
  res.json({ ok: true });
});

router.get('/me', requiereLogin, (req, res) => {
  res.json({ usuario: publico(req.usuario) });
});

export default router;
