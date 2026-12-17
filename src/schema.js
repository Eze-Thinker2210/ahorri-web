// Esquema de la base (4 tablas, 3FN) y datos semilla.
// Se ejecuta solo en el arranque: CREATE TABLE IF NOT EXISTS + seed si la base está vacía.

import bcrypt from 'bcryptjs';
import { hoy, lunes, sumarDias } from './util.js';

const SQL_TABLAS = `
CREATE TABLE IF NOT EXISTS roles (
  id      SERIAL PRIMARY KEY,
  nombre  VARCHAR(20) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS usuarios (
  id                   SERIAL PRIMARY KEY,
  nombre               VARCHAR(80)  NOT NULL,
  email                VARCHAR(120) NOT NULL UNIQUE,
  password_hash        VARCHAR(100) NOT NULL,
  rol_id               INT NOT NULL REFERENCES roles(id),
  presupuesto_semanal  NUMERIC(12,2) NOT NULL DEFAULT 40000 CHECK (presupuesto_semanal > 0),
  activo               BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categorias (
  id      SERIAL PRIMARY KEY,
  nombre  VARCHAR(40) NOT NULL UNIQUE,
  icono   VARCHAR(16) NOT NULL DEFAULT '💸',
  color   VARCHAR(7)  NOT NULL DEFAULT '#1f7a4d'
);

CREATE TABLE IF NOT EXISTS gastos (
  id            SERIAL PRIMARY KEY,
  usuario_id    INT NOT NULL REFERENCES usuarios(id)   ON DELETE CASCADE,
  categoria_id  INT NOT NULL REFERENCES categorias(id) ON DELETE RESTRICT,
  monto         NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  descripcion   VARCHAR(120) NOT NULL DEFAULT '',
  fecha         DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE INDEX IF NOT EXISTS idx_gastos_usuario_fecha ON gastos (usuario_id, fecha);
`;

export async function crearTablas(db) {
  await db.exec(SQL_TABLAS);
}

// ---------- Datos semilla ----------

export const DEMO = {
  admin: { nombre: 'Administrador', email: 'admin@ahorri.app', password: 'Admin1234!' },
  usuario: { nombre: 'Usuario Demo', email: 'demo@ahorri.app', password: 'Demo1234!', presupuesto: 45000 },
};

// Cada categoría trae: probabilidad de aparecer en un día, rango de montos y descripciones típicas.
const CATEGORIAS = [
  { nombre: 'Café y snacks', icono: '☕', color: '#8a5a2b', p: 0.7, min: 1800, max: 3600,
    desc: ['Café con leche', 'Medialunas', 'Cortado y tostado', 'Alfajor y café'] },
  { nombre: 'Delivery', icono: '🛵', color: '#d9480f', p: 0.1, min: 6500, max: 11000,
    desc: ['Pizza', 'Hamburguesas', 'Sushi', 'Empanadas'] },
  { nombre: 'Transporte', icono: '🚌', color: '#1971c2', p: 0.7, min: 900, max: 2000,
    desc: ['Carga SUBE', 'Colectivo', 'Subte'] },
  { nombre: 'Kiosco', icono: '🍫', color: '#c2255c', p: 0.45, min: 900, max: 2600,
    desc: ['Agua y chicles', 'Chocolate', 'Gaseosa', 'Galletitas'] },
  { nombre: 'Suscripciones', icono: '📺', color: '#6741d9', p: 0, min: 0, max: 0, desc: [] },
  { nombre: 'Compras online', icono: '🛍️', color: '#0c8599', p: 0.05, min: 5000, max: 12000,
    desc: ['Funda de celular', 'Cable USB', 'Remera', 'Libro'] },
  { nombre: 'Salidas', icono: '🍻', color: '#e67700', p: 0.35, min: 6000, max: 13000, soloFinde: true,
    desc: ['Cerveza con amigos', 'Cine', 'Bar', 'Cena afuera'] },
];

// Suscripciones fijas: [día de la semana (0 = lunes), descripción, monto]
const SUSCRIPCIONES = [
  [1, 'Spotify', 4300],
  [3, 'Netflix', 7900],
];

/** Generador pseudoaleatorio determinístico (mulberry32): la demo sale siempre igual. */
function generador(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gastos de las últimas 4 semanas (la actual incluida, hasta hoy). */
function generarGastos(idsCategoria) {
  const rnd = generador(2210);
  const elegir = (lista) => lista[Math.floor(rnd() * lista.length)];
  const redondear = (n) => Math.round(n / 50) * 50;

  const gastos = [];
  const fin = hoy();
  const inicio = sumarDias(lunes(fin), -21);

  for (let i = 0, fecha = inicio; fecha <= fin; i++, fecha = sumarDias(inicio, i)) {
    const diaSemana = i % 7; // 0 = lunes ... 6 = domingo
    const finde = diaSemana >= 4; // viernes, sábado y domingo

    for (const cat of CATEGORIAS) {
      if (cat.soloFinde && !finde) continue;
      if (rnd() >= cat.p) continue;
      gastos.push({
        categoria_id: idsCategoria[cat.nombre],
        monto: redondear(cat.min + rnd() * (cat.max - cat.min)),
        descripcion: elegir(cat.desc),
        fecha,
      });
    }

    for (const [dia, descripcion, monto] of SUSCRIPCIONES) {
      // Una suscripción por semana alternada: parece un cobro mensual repartido.
      if (diaSemana === dia && (Math.floor(i / 7) + dia) % 2 === 0) {
        gastos.push({ categoria_id: idsCategoria['Suscripciones'], monto, descripcion, fecha });
      }
    }
  }
  return gastos;
}

export async function cargarSemilla(db) {
  await db.exec(`INSERT INTO roles (nombre) VALUES ('admin'), ('usuario') ON CONFLICT (nombre) DO NOTHING;`);

  const { rows: hayUsuarios } = await db.query('SELECT 1 FROM usuarios LIMIT 1');
  if (hayUsuarios.length > 0) return; // ya inicializada

  // Categorías
  for (const c of CATEGORIAS) {
    await db.query(
      'INSERT INTO categorias (nombre, icono, color) VALUES ($1, $2, $3) ON CONFLICT (nombre) DO NOTHING',
      [c.nombre, c.icono, c.color],
    );
  }
  const { rows: cats } = await db.query('SELECT id, nombre FROM categorias');
  const idsCategoria = Object.fromEntries(cats.map((c) => [c.nombre, c.id]));

  // Usuarios demo (ON CONFLICT: si dos instancias arrancan a la vez, no se duplican)
  const { admin, usuario } = DEMO;
  await db.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol_id)
     VALUES ($1, $2, $3, (SELECT id FROM roles WHERE nombre = 'admin'))
     ON CONFLICT (email) DO NOTHING`,
    [admin.nombre, admin.email, bcrypt.hashSync(admin.password, 10)],
  );
  const { rows: nuevo } = await db.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol_id, presupuesto_semanal)
     VALUES ($1, $2, $3, (SELECT id FROM roles WHERE nombre = 'usuario'), $4)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [usuario.nombre, usuario.email, bcrypt.hashSync(usuario.password, 10), usuario.presupuesto],
  );
  if (nuevo.length === 0) return;

  // Gastos de ejemplo del usuario demo, en un solo INSERT de muchas filas
  const demoId = nuevo[0].id;
  const gastos = generarGastos(idsCategoria);
  const valores = [];
  const params = [];
  gastos.forEach((g, i) => {
    const b = i * 5;
    valores.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`);
    params.push(demoId, g.categoria_id, g.monto, g.descripcion, g.fecha);
  });
  await db.query(
    `INSERT INTO gastos (usuario_id, categoria_id, monto, descripcion, fecha) VALUES ${valores.join(', ')}`,
    params,
  );
}

/** Borra todas las tablas (solo lo usa el script db:reset con DATABASE_URL). */
export const SQL_BORRAR = 'DROP TABLE IF EXISTS gastos, categorias, usuarios, roles CASCADE;';
