// /api/admin → estadísticas globales, CRUD de usuarios y CRUD de categorías (rol "admin").

import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, uno } from '../db.js';
import { ah, HttpError, validar, hoy, lunes, sumarDias } from '../util.js';
import { requiereRol } from '../auth.js';

const router = Router();
router.use(requiereRol('admin'));

const ROLES = ['admin', 'usuario'];

// ================= Estadísticas =================

router.get('/stats', ah(async (req, res) => {
  const inicio = lunes(hoy());
  const fin = sumarDias(inicio, 6);

  const [totales, porCategoria] = await Promise.all([
    uno(
      `SELECT
         (SELECT COUNT(*) FROM usuarios)                        AS usuarios,
         (SELECT COUNT(*) FROM usuarios WHERE activo)           AS activos,
         (SELECT COUNT(*) FROM categorias)                      AS categorias,
         (SELECT COUNT(*) FROM gastos)                          AS gastos,
         (SELECT COALESCE(SUM(monto), 0) FROM gastos)           AS monto_total,
         (SELECT COALESCE(SUM(monto), 0) FROM gastos
           WHERE fecha BETWEEN $1 AND $2)                       AS monto_semana`,
      [inicio, fin],
    ),
    query(
      `SELECT c.id, c.nombre, c.icono, c.color,
              COUNT(g.id) AS cantidad, COALESCE(SUM(g.monto), 0) AS total
         FROM categorias c LEFT JOIN gastos g ON g.categoria_id = c.id
        GROUP BY c.id, c.nombre, c.icono, c.color
        ORDER BY total DESC, c.nombre`,
    ),
  ]);

  res.json({ ...totales, semana: { inicio, fin }, porCategoria: porCategoria.rows });
}));

// ================= Usuarios =================

const SELECT_USUARIO = `
  SELECT u.id, u.nombre, u.email, r.nombre AS rol, u.activo, u.presupuesto_semanal, u.creado_en,
         COUNT(g.id) AS cantidad_gastos, COALESCE(SUM(g.monto), 0) AS total_gastado
    FROM usuarios u
    JOIN roles r ON r.id = u.rol_id
    LEFT JOIN gastos g ON g.usuario_id = u.id`;
const GROUP_USUARIO = 'GROUP BY u.id, r.nombre';

const buscarUsuario = (id) => uno(`${SELECT_USUARIO} WHERE u.id = $1 ${GROUP_USUARIO}`, [id]);

async function emailLibre(email, exceptoId = 0) {
  const r = await uno('SELECT 1 FROM usuarios WHERE email = $1 AND id <> $2', [email, exceptoId]);
  if (r) throw new HttpError(409, 'Ya existe un usuario con ese email.');
}

function validarRol(rol) {
  if (!ROLES.includes(rol)) throw new HttpError(400, 'Rol inválido.');
  return rol;
}

router.get('/usuarios', ah(async (req, res) => {
  const { rows } = await query(`${SELECT_USUARIO} ${GROUP_USUARIO} ORDER BY u.id`);
  res.json({ usuarios: rows });
}));

router.post('/usuarios', ah(async (req, res) => {
  const b = req.body ?? {};
  const nombre = validar.texto(b.nombre, 'Nombre', { min: 2, max: 80 });
  const email = validar.email(b.email);
  const password = validar.password(b.password);
  const rol = validarRol(b.rol ?? 'usuario');
  const presupuesto = b.presupuesto_semanal ? validar.monto(b.presupuesto_semanal, 'Presupuesto') : 40000;
  await emailLibre(email);

  const { rows } = await query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol_id, presupuesto_semanal, activo)
     VALUES ($1, $2, $3, (SELECT id FROM roles WHERE nombre = $4), $5, $6) RETURNING id`,
    [nombre, email, await bcrypt.hash(password, 10), rol, presupuesto, b.activo !== false],
  );
  res.status(201).json({ usuario: await buscarUsuario(rows[0].id) });
}));

router.put('/usuarios/:id', ah(async (req, res) => {
  const id = validar.id(req.params.id);
  const actual = await buscarUsuario(id);
  if (!actual) throw new HttpError(404, 'Usuario no encontrado.');

  const b = req.body ?? {};
  const nombre = b.nombre !== undefined ? validar.texto(b.nombre, 'Nombre', { min: 2, max: 80 }) : actual.nombre;
  const email = b.email !== undefined ? validar.email(b.email) : actual.email;
  const rol = b.rol !== undefined ? validarRol(b.rol) : actual.rol;
  const activo = b.activo !== undefined ? Boolean(b.activo) : actual.activo;
  const presupuesto = b.presupuesto_semanal !== undefined
    ? validar.monto(b.presupuesto_semanal, 'Presupuesto')
    : actual.presupuesto_semanal;

  // El admin no puede quitarse el rol ni desactivarse a sí mismo (se quedaría afuera).
  if (id === req.usuario.id) {
    if (rol !== 'admin') throw new HttpError(400, 'No podés quitarte el rol de administrador.');
    if (!activo) throw new HttpError(400, 'No podés desactivar tu propia cuenta.');
  }
  await emailLibre(email, id);

  await query(
    `UPDATE usuarios
        SET nombre = $1, email = $2, rol_id = (SELECT id FROM roles WHERE nombre = $3),
            activo = $4, presupuesto_semanal = $5
      WHERE id = $6`,
    [nombre, email, rol, activo, presupuesto, id],
  );

  // Reset de contraseña (opcional)
  if (b.password) {
    const password = validar.password(b.password);
    await query('UPDATE usuarios SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(password, 10), id]);
  }

  res.json({ usuario: await buscarUsuario(id) });
}));

router.delete('/usuarios/:id', ah(async (req, res) => {
  const id = validar.id(req.params.id);
  if (id === req.usuario.id) throw new HttpError(400, 'No podés eliminar tu propia cuenta.');
  // ON DELETE CASCADE: se borran también sus gastos
  const { rows } = await query('DELETE FROM usuarios WHERE id = $1 RETURNING id', [id]);
  if (rows.length === 0) throw new HttpError(404, 'Usuario no encontrado.');
  res.json({ ok: true, id });
}));

// ================= Categorías =================

function leerCategoria(b = {}) {
  return {
    nombre: validar.texto(b.nombre, 'Nombre', { min: 2, max: 40 }),
    icono: validar.texto(b.icono, 'Ícono', { min: 1, max: 16 }),
    color: validar.color(b.color),
  };
}

async function nombreLibre(nombre, exceptoId = 0) {
  const r = await uno('SELECT 1 FROM categorias WHERE LOWER(nombre) = LOWER($1) AND id <> $2', [nombre, exceptoId]);
  if (r) throw new HttpError(409, 'Ya existe una categoría con ese nombre.');
}

const SELECT_CATEGORIA = `
  SELECT c.id, c.nombre, c.icono, c.color, COUNT(g.id) AS cantidad_gastos
    FROM categorias c LEFT JOIN gastos g ON g.categoria_id = c.id`;

router.get('/categorias', ah(async (req, res) => {
  const { rows } = await query(`${SELECT_CATEGORIA} GROUP BY c.id ORDER BY c.nombre`);
  res.json({ categorias: rows });
}));

router.post('/categorias', ah(async (req, res) => {
  const c = leerCategoria(req.body);
  await nombreLibre(c.nombre);
  const { rows } = await query(
    'INSERT INTO categorias (nombre, icono, color) VALUES ($1, $2, $3) RETURNING id',
    [c.nombre, c.icono, c.color],
  );
  const categoria = await uno(`${SELECT_CATEGORIA} WHERE c.id = $1 GROUP BY c.id`, [rows[0].id]);
  res.status(201).json({ categoria });
}));

router.put('/categorias/:id', ah(async (req, res) => {
  const id = validar.id(req.params.id);
  const c = leerCategoria(req.body);
  await nombreLibre(c.nombre, id);
  const { rows } = await query(
    'UPDATE categorias SET nombre = $1, icono = $2, color = $3 WHERE id = $4 RETURNING id',
    [c.nombre, c.icono, c.color, id],
  );
  if (rows.length === 0) throw new HttpError(404, 'Categoría no encontrada.');
  const categoria = await uno(`${SELECT_CATEGORIA} WHERE c.id = $1 GROUP BY c.id`, [id]);
  res.json({ categoria });
}));

router.delete('/categorias/:id', ah(async (req, res) => {
  const id = validar.id(req.params.id);
  const uso = await uno('SELECT COUNT(*) AS n FROM gastos WHERE categoria_id = $1', [id]);
  if (uso.n > 0) {
    // ON DELETE RESTRICT en la base: además lo avisamos con un mensaje claro
    throw new HttpError(409, `No se puede eliminar: la categoría tiene ${uso.n} gasto(s) asociados.`);
  }
  const { rows } = await query('DELETE FROM categorias WHERE id = $1 RETURNING id', [id]);
  if (rows.length === 0) throw new HttpError(404, 'Categoría no encontrada.');
  res.json({ ok: true, id });
}));

export default router;
