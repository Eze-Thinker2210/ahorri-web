// Conexión a la base de datos.
// - Local (sin DATABASE_URL): PGlite, un PostgreSQL embebido que guarda en ./data
// - Producción (con DATABASE_URL): PostgreSQL real con el driver `pg` (Neon, Supabase...)
// El resto del código solo usa query() y exec(): no sabe cuál de los dos está activo.

import fs from 'node:fs';
import path from 'node:path';
import { DATABASE_URL } from './config.js';
import { crearTablas, cargarSemilla } from './schema.js';

export const DATA_DIR = path.resolve('data', 'pgdata');

// Tipos de Postgres que convertimos igual en ambos drivers:
const OID = { INT8: 20, NUMERIC: 1700, DATE: 1082 };
const parsers = {
  [OID.INT8]: (v) => Number(v), // COUNT(*) devuelve bigint
  [OID.NUMERIC]: (v) => parseFloat(v), // montos
  [OID.DATE]: (v) => v, // fechas como texto 'YYYY-MM-DD' (sin corrimientos de zona horaria)
};

let driver = null; // { query(sql, params), exec(sql), close() }

async function conectar() {
  if (DATABASE_URL) {
    const { default: pg } = await import('pg');
    for (const [oid, fn] of Object.entries(parsers)) pg.types.setTypeParser(Number(oid), fn);
    const pool = new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: /localhost|127\.0\.0\.1/.test(DATABASE_URL) ? false : { rejectUnauthorized: false },
      max: 3,
    });
    return {
      nombre: 'PostgreSQL (DATABASE_URL)',
      query: (sql, params = []) => pool.query(sql, params),
      exec: (sql) => pool.query(sql),
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new PGlite(DATA_DIR, { parsers });
  await db.waitReady;
  return {
    nombre: `PGlite (${path.relative(process.cwd(), DATA_DIR)})`,
    query: (sql, params = []) => db.query(sql, params),
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
  };
}

let inicio = null;

/** Conecta, crea las tablas y carga los datos demo (una sola vez). */
export function initDb() {
  inicio ??= (async () => {
    driver = await conectar();
    await crearTablas(driver);
    await cargarSemilla(driver);
    return driver.nombre;
  })().catch((err) => {
    inicio = null; // permite reintentar en el próximo request
    throw err;
  });
  return inicio;
}

/** Consulta parametrizada ($1, $2...). Devuelve { rows }. */
export async function query(sql, params = []) {
  await initDb();
  return driver.query(sql, params);
}

/** Atajo: devuelve la primera fila o null. */
export async function uno(sql, params = []) {
  const { rows } = await query(sql, params);
  return rows[0] ?? null;
}

export async function cerrarDb() {
  if (driver) await driver.close();
  driver = null;
  inicio = null;
}
