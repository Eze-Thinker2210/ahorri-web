// npm run db:reset → borra la base y la recrea con los datos demo.

import fs from 'node:fs';
import { DATABASE_URL } from './config.js';
import { DATA_DIR, initDb, query, cerrarDb } from './db.js';
import { SQL_BORRAR, DEMO } from './schema.js';

if (DATABASE_URL) {
  // Postgres remoto: conectar, borrar las tablas y volver a inicializar.
  await initDb();
  await query(SQL_BORRAR);
  await cerrarDb();
} else {
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
}

const motor = await initDb();
const { rows } = await query(`
  SELECT (SELECT COUNT(*) FROM usuarios)   AS usuarios,
         (SELECT COUNT(*) FROM categorias) AS categorias,
         (SELECT COUNT(*) FROM gastos)     AS gastos`);
await cerrarDb();

console.log(`✅ Base recreada en ${motor}`);
console.log(`   ${rows[0].usuarios} usuarios · ${rows[0].categorias} categorías · ${rows[0].gastos} gastos`);
console.log(`   admin → ${DEMO.admin.email} / ${DEMO.admin.password}`);
console.log(`   demo  → ${DEMO.usuario.email} / ${DEMO.usuario.password}`);
