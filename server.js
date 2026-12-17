// Ahorri Web: servidor Express.
// Sirve la API REST (/api/...), las páginas protegidas por rol y los archivos estáticos de /public.

import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { PORT } from './src/config.js';
import { initDb, query } from './src/db.js';
import { HttpError, ah } from './src/util.js';
import { leerSesion, protegerPagina, requiereLogin, inicioPorRol } from './src/auth.js';
import authRoutes from './src/routes/auth.js';
import gastosRoutes from './src/routes/gastos.js';
import resumenRoutes from './src/routes/resumen.js';
import adminRoutes from './src/routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public');

export const app = express();
app.set('trust proxy', 1); // detrás del proxy de Vercel, req.ip es la IP real
app.disable('x-powered-by');

// ---------- Middlewares globales ----------
app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());

// Cabeceras de seguridad básicas
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  next();
});

// ---------- API ----------
app.use('/api/auth', authRoutes);
app.use('/api/gastos', gastosRoutes);
app.use('/api/resumen', resumenRoutes);
app.use('/api/admin', adminRoutes);

// Categorías: las ve cualquier usuario logueado (las edita solo el admin, en /api/admin/categorias)
app.get('/api/categorias', requiereLogin, ah(async (req, res) => {
  const { rows } = await query('SELECT id, nombre, icono, color FROM categorias ORDER BY nombre');
  res.json({ categorias: rows });
}));

app.use('/api', (req, res, next) => next(new HttpError(404, 'Ruta de la API inexistente.')));

// ---------- Páginas ----------
const pagina = (archivo) => (req, res) => res.sendFile(path.join(PUBLIC, archivo));

// Login: si ya hay sesión, va directo a su página según el rol
app.get('/', ah(async (req, res, next) => {
  const usuario = await leerSesion(req);
  if (usuario) return res.redirect(inicioPorRol(usuario.rol));
  next();
}), pagina('index.html'));

// Páginas protegidas: el rol se valida EN EL SERVIDOR antes de enviar el HTML
app.get('/app', protegerPagina('usuario'), pagina('app.html'));
app.get('/admin', protegerPagina('admin'), pagina('admin.html'));

// Evita saltear la protección pidiendo el .html directamente
app.get(['/index.html', '/app.html', '/admin.html'], (req, res) => {
  res.redirect(req.path.replace('.html', '').replace('/index', '/'));
});

app.use(express.static(PUBLIC, { index: false }));

// ---------- 404 y errores ----------
app.use((req, res, next) => next(new HttpError(404, 'Página no encontrada.')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  let mensaje = err.message;

  if (err.type === 'entity.parse.failed') mensaje = 'El cuerpo de la petición no es JSON válido.';
  else if (err.type === 'entity.too.large') mensaje = 'La petición es demasiado grande.';
  else if (err.code === '23505') [status, mensaje] = [409, 'Ya existe un registro con ese valor.'];
  else if (err.code === '23503') [status, mensaje] = [409, 'El registro está relacionado con otros datos.'];
  else if (err.code === '23514') [status, mensaje] = [400, 'Algún valor no cumple las reglas de la base.'];

  if (status >= 500) {
    console.error(err);
    mensaje = 'Error interno del servidor.';
  }

  if (req.path.startsWith('/api/') || req.accepts(['json', 'html']) === 'json') {
    return res.status(status).json({ error: mensaje });
  }
  res.status(status).type('html').send(
    `<!doctype html><html lang="es"><meta charset="utf-8"><title>${status} · Ahorri</title>` +
      `<body style="font-family:system-ui;padding:2rem;background:#f6f4ef;color:#1c1f1a">` +
      `<h1>${status}</h1><p>${status === 404 ? 'Página no encontrada.' : 'Ocurrió un error.'}</p>` +
      `<p><a href="/">Volver al inicio</a></p></body></html>`,
  );
});

// ---------- Arranque local (en Vercel se importa `app` desde api/index.js) ----------
const esPrincipal = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (esPrincipal) {
  const motor = await initDb();
  app.listen(PORT, () => {
    console.log(`🐜 Ahorri Web en http://localhost:${PORT}`);
    console.log(`   Base de datos: ${motor}`);
  });
}

export default app;
