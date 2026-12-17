// /api/resumen → reporte semanal, score de ahorro, total en USD y presupuesto (rol "usuario").

import { Router } from 'express';
import { query, uno } from '../db.js';
import { ah, validar, hoy, lunes, sumarDias } from '../util.js';
import { requiereRol } from '../auth.js';

const router = Router();
router.use(requiereRol('usuario'));

// ---------- Score de ahorro (0 a 100) ----------

/**
 * ratio = total / presupuesto
 * score = clamp(round(100 * (1.5 - ratio)), 0, 100)
 * ≤ 50 % del presupuesto → 100 · 100 % → 50 · ≥ 150 % → 0
 */
export function calcularScore(total, presupuesto) {
  const ratio = presupuesto > 0 ? total / presupuesto : 0;
  return Math.min(100, Math.max(0, Math.round(100 * (1.5 - ratio))));
}

export function nivelScore(score) {
  if (score >= 80) return 'Excelente';
  if (score >= 55) return 'Bien';
  if (score >= 30) return 'Atención';
  return 'Crítico';
}

// ---------- Dólar oficial (dolarapi.com) con caché de 1 hora ----------

const API_DOLAR = 'https://dolarapi.com/v1/dolares/oficial';
const CACHE_OK_MS = 60 * 60 * 1000;
const CACHE_ERROR_MS = 5 * 60 * 1000; // si falla, no reintentar en cada request
let cacheDolar = { valor: null, vence: 0 };

export async function dolarOficial() {
  if (cacheDolar.vence > Date.now()) return cacheDolar.valor;
  try {
    const r = await fetch(API_DOLAR, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    const venta = Number(d.venta);
    if (!Number.isFinite(venta) || venta <= 0) throw new Error('Respuesta inválida');
    cacheDolar = {
      valor: { venta, actualizado: d.fechaActualizacion ?? null },
      vence: Date.now() + CACHE_OK_MS,
    };
  } catch (err) {
    console.warn('No se pudo obtener el dólar oficial:', err.message);
    cacheDolar = { valor: null, vence: Date.now() + CACHE_ERROR_MS };
  }
  return cacheDolar.valor;
}

// ---------- Rutas ----------

// GET /api/resumen?semana=AAAA-MM-DD (cualquier día de la semana; por defecto, la actual)
router.get('/', ah(async (req, res) => {
  const ref = validar.fecha(req.query.semana, 'Semana', { opcional: true }) ?? hoy();
  const inicio = lunes(ref);
  const fin = sumarDias(inicio, 6);
  const inicioAnterior = sumarDias(inicio, -7);
  const uid = req.usuario.id;

  const [porDia, porCategoria, anterior, dolar] = await Promise.all([
    query(
      `SELECT fecha, SUM(monto) AS total, COUNT(*) AS cantidad
         FROM gastos WHERE usuario_id = $1 AND fecha BETWEEN $2 AND $3
        GROUP BY fecha`,
      [uid, inicio, fin],
    ),
    query(
      `SELECT c.id, c.nombre, c.icono, c.color, SUM(g.monto) AS total, COUNT(*) AS cantidad
         FROM gastos g JOIN categorias c ON c.id = g.categoria_id
        WHERE g.usuario_id = $1 AND g.fecha BETWEEN $2 AND $3
        GROUP BY c.id, c.nombre, c.icono, c.color
        ORDER BY total DESC`,
      [uid, inicio, fin],
    ),
    uno(
      `SELECT COALESCE(SUM(monto), 0) AS total
         FROM gastos WHERE usuario_id = $1 AND fecha BETWEEN $2 AND $3`,
      [uid, inicioAnterior, sumarDias(inicio, -1)],
    ),
    dolarOficial(),
  ]);

  // Los 7 días de la semana, aunque alguno no tenga gastos
  const mapa = new Map(porDia.rows.map((r) => [r.fecha, r]));
  const dias = Array.from({ length: 7 }, (_, i) => {
    const fecha = sumarDias(inicio, i);
    return { fecha, total: mapa.get(fecha)?.total ?? 0, cantidad: mapa.get(fecha)?.cantidad ?? 0 };
  });

  const total = dias.reduce((acc, d) => acc + d.total, 0);
  const cantidad = dias.reduce((acc, d) => acc + d.cantidad, 0);
  const presupuesto = req.usuario.presupuesto_semanal;
  const score = calcularScore(total, presupuesto);
  const totalAnterior = anterior.total;

  res.json({
    semana: { inicio, fin, esActual: inicio === lunes(hoy()) },
    presupuesto,
    total,
    cantidad,
    porcentajeUsado: Math.round((total / presupuesto) * 100),
    restante: Math.round((presupuesto - total) * 100) / 100,
    score,
    nivel: nivelScore(score),
    anterior: {
      total: totalAnterior,
      // variación % contra la semana anterior (null si la anterior fue 0)
      variacion: totalAnterior > 0 ? Math.round(((total - totalAnterior) / totalAnterior) * 100) : null,
    },
    usd: dolar
      ? { cotizacion: dolar.venta, total: Math.round((total / dolar.venta) * 100) / 100, actualizado: dolar.actualizado }
      : null,
    porDia: dias,
    porCategoria: porCategoria.rows,
  });
}));

router.put('/presupuesto', ah(async (req, res) => {
  const presupuesto = validar.monto(req.body?.presupuesto, 'Presupuesto');
  await query('UPDATE usuarios SET presupuesto_semanal = $1 WHERE id = $2', [presupuesto, req.usuario.id]);
  res.json({ presupuesto_semanal: presupuesto });
}));

export default router;
