// Configuración central: lee .env (si existe) y expone las variables.
try {
  process.loadEnvFile();
} catch {
  // Sin .env: se usan los valores por defecto.
}

export const PORT = Number(process.env.PORT) || 3000;
export const DATABASE_URL = process.env.DATABASE_URL || '';
export const IS_PROD = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

export const JWT_SECRET = process.env.JWT_SECRET || 'ahorri-dev-secret-solo-para-local';
if (!process.env.JWT_SECRET) {
  console.warn('⚠️  JWT_SECRET no definido: se usa un secreto de desarrollo. Definilo en .env o en Vercel.');
}
