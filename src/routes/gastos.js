// /api/gastos → CRUD de gastos del usuario logueado (rol "usuario").
// Todas las consultas filtran por usuario_id = req.usuario.id: nadie puede ver ni tocar gastos ajenos.

import { Router } from 'express';
import { query, uno } from '../db.js';
import { ah, HttpError, validar, hoy } from '../util.js';
import { requiereRol } from '../auth.js';

const router = Router();
router.use(requiereRol('usuario'));

const SELECT_GASTO = `
  SELECT g.id, g.monto, g.descripcion, g.fecha, g.categoria_id,
         c.nombre AS categoria, c.icono, c.color
    FROM gastos g JOIN categorias c ON c.id = g.categoria_id`;

/** Valida el body de alta/edición. */
async function leerGasto(body = {}) {
  const categoria_id = validar.id(body.categoria_id, 'Categoría');
  const monto = validar.monto(body.monto);
  const descripcion = validar.texto(body.descripcion, 'Descripción', { max: 120, opcional: true });
  const fecha = validar.fecha(body.fecha || hoy());
  if (fecha > hoy()) throw new HttpError(400, 'La fecha no puede ser futura.');

  const cat = await uno('SELECT 1 FROM categorias WHERE id = $1', [categoria_id]);
  if (!cat) throw new HttpError(400, 'La categoría no existe.');
  return { categoria_id, monto, descripcion, fecha };
}

// Listar con filtros: ?q=texto&categoria=id&desde=AAAA-MM-DD&hasta=AAAA-MM-DD
router.get('/', ah(async (req, res) => {
  const condiciones = ['g.usuario_id = $1'];
  const params = [req.usuario.id];
  const agregar = (sql, valor) => {
    params.push(valor);
    condiciones.push(sql.replaceAll('?', `$${params.length}`)); // ? → $n (consulta parametrizada)
  };

  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  if (q) agregar('(g.descripcion ILIKE ? OR c.nombre ILIKE ?)', `%${q}%`);
  if (req.query.categoria) agregar('g.categoria_id = ?', validar.id(req.query.categoria, 'Categoría'));
  if (req.query.desde) agregar('g.fecha >= ?', validar.fecha(req.query.desde, 'Desde'));
  if (req.query.hasta) agregar('g.fecha <= ?', validar.fecha(req.query.hasta, 'Hasta'));

  const { rows } = await query(
    `${SELECT_GASTO} WHERE ${condiciones.join(' AND ')} ORDER BY g.fecha DESC, g.id DESC LIMIT 500`,
    params,
  );
  res.json({ gastos: rows });
}));

router.post('/', ah(async (req, res) => {
  const g = await leerGasto(req.body);
  const { rows } = await query(
    `INSERT INTO gastos (usuario_id, categoria_id, monto, descripcion, fecha)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [req.usuario.id, g.categoria_id, g.monto, g.descripcion, g.fecha],
  );
  const gasto = await uno(`${SELECT_GASTO} WHERE g.id = $1`, [rows[0].id]);
  res.status(201).json({ gasto });
}));

router.put('/:id', ah(async (req, res) => {
  const id = validar.id(req.params.id);
  const g = await leerGasto(req.body);
  const { rows } = await query(
    `UPDATE gastos SET categoria_id = $1, monto = $2, descripcion = $3, fecha = $4
      WHERE id = $5 AND usuario_id = $6 RETURNING id`,
    [g.categoria_id, g.monto, g.descripcion, g.fecha, id, req.usuario.id],
  );
  if (rows.length === 0) throw new HttpError(404, 'Gasto no encontrado.');
  const gasto = await uno(`${SELECT_GASTO} WHERE g.id = $1`, [id]);
  res.json({ gasto });
}));

router.delete('/:id', ah(async (req, res) => {
  const id = validar.id(req.params.id);
  const { rows } = await query(
    'DELETE FROM gastos WHERE id = $1 AND usuario_id = $2 RETURNING id',
    [id, req.usuario.id],
  );
  if (rows.length === 0) throw new HttpError(404, 'Gasto no encontrado.');
  res.json({ ok: true, id });
}));

export default router;
