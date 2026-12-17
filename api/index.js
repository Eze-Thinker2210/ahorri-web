// Entrada para Vercel: exporta la app de Express como función serverless.
// En Vercel no hay disco persistente, así que se usa DATABASE_URL (Neon o Supabase).
// La base se inicializa sola (tablas + datos demo) en el primer request.
import app from '../server.js';

export default app;
