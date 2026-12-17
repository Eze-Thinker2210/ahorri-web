# 🐜 Ahorri Web 1.0

Aplicación web para registrar **gastos hormiga**: el café, el delivery, el kiosco, la SUBE. Son gastos chicos y diarios que, sumados, pesan.
Muestra un **reporte semanal** (de lunes a domingo), un **score de ahorro de 0 a 100** según tu presupuesto y el total convertido a **dólar oficial**.

> Proyecto final de **Programación Web (GPI-402) · INCADE**. Autor: Ezequiel Báez.
> Versión web de la app Android *Ahorri*.

![Dashboard del usuario](docs/capturas/dashboard.png)

---

## Cómo correrlo

Requisito: **Node.js 20 o superior**. No hace falta instalar PostgreSQL.

```bash
npm install
npm start            # http://localhost:3000
```

### Cuentas demo

En la pantalla de login también hay botones de acceso directo.

| Rol | Email | Contraseña |
|---|---|---|
| Usuario | `demo@ahorri.app` | `Demo1234!` |
| Administrador | `admin@ahorri.app` | `Admin1234!` |

---

## Roles y permisos

| Acción | usuario | admin |
|---|:-:|:-:|
| Registrarse (siempre crea el rol `usuario`) | ✅ | — |
| CRUD de **sus propios** gastos | ✅ | ❌ |
| Ver el reporte semanal, el score y el total en USD | ✅ | ❌ |
| Editar su presupuesto semanal | ✅ | ❌ |
| CRUD de categorías | ❌ | ✅ |
| CRUD de usuarios (rol, activo, reset de contraseña) | ❌ | ✅ |
| Estadísticas globales | ❌ | ✅ |

**Cómo se protege:**
- Las páginas `/app` (usuario) y `/admin` (admin) se validan **en el servidor antes de enviar el HTML**. Si el rol no corresponde, el servidor redirige.
- Si un usuario logueado llama a la API de admin, recibe un **403**. Cambiar el rol desde las DevTools no sirve: el rol se lee de la base de datos.
- Cada consulta de gastos filtra por `usuario_id` del usuario logueado, así que nadie puede ver ni modificar gastos ajenos.
- **El usuario se revalida en la base en cada request.** Si el admin lo desactiva, su sesión abierta deja de valer en el momento.
- El admin no puede quitarse el rol, desactivarse ni eliminarse a sí mismo.
- No se puede borrar una categoría que tiene gastos: devuelve un **409**, con `ON DELETE RESTRICT` en la base.

---

## Modelo de datos

```mermaid
erDiagram
    roles ||--o{ usuarios : tiene
    usuarios ||--o{ gastos : registra
    categorias ||--o{ gastos : clasifica

    roles {
        int id PK
        varchar nombre UK
    }
    usuarios {
        int id PK
        varchar nombre
        varchar email UK
        varchar password_hash
        int rol_id FK
        numeric presupuesto_semanal
        boolean activo
        timestamptz creado_en
    }
    categorias {
        int id PK
        varchar nombre UK
        varchar icono
        varchar color
    }
    gastos {
        int id PK
        int usuario_id FK
        int categoria_id FK
        numeric monto
        varchar descripcion
        date fecha
    }
```

**Reglas de integridad:**
- `gastos.usuario_id` usa `ON DELETE CASCADE`: si se borra un usuario, se borran sus gastos.
- `gastos.categoria_id` usa `ON DELETE RESTRICT`: no se puede borrar una categoría en uso.
- `CHECK (monto > 0)`, `CHECK (presupuesto_semanal > 0)` y `email UNIQUE`.
- Índice `(usuario_id, fecha)` para acelerar el reporte semanal.

---

## API REST

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| POST | `/api/auth/login` | público | Login. Bloquea después de 10 intentos fallidos en 15 min por IP |
| POST | `/api/auth/registro` | público | Alta de usuario (siempre con rol `usuario`) |
| POST | `/api/auth/logout` | logueado | Cierra la sesión |
| GET | `/api/auth/me` | logueado | Datos del usuario actual |
| GET | `/api/categorias` | logueado | Lista de categorías |
| GET | `/api/gastos?q=&categoria=&desde=&hasta=` | usuario | Lista y filtra los gastos propios |
| POST / PUT / DELETE | `/api/gastos[/:id]` | usuario | Crear, editar y eliminar un gasto |
| GET | `/api/resumen?semana=AAAA-MM-DD` | usuario | Reporte semanal, score y USD |
| PUT | `/api/resumen/presupuesto` | usuario | Cambiar el presupuesto semanal |
| GET | `/api/admin/stats` | admin | Totales globales y gasto por categoría |
| GET / POST / PUT / DELETE | `/api/admin/usuarios[/:id]` | admin | CRUD de usuarios |
| GET / POST / PUT / DELETE | `/api/admin/categorias[/:id]` | admin | CRUD de categorías |

Los errores se devuelven como JSON `{ "error": "mensaje" }`, con los códigos 400, 401, 403, 404, 409 y 429.

---

## Lógica de negocio

**Score semanal (0 a 100):**

```
ratio = total_semana / presupuesto_semanal
score = clamp(round(100 × (1.5 − ratio)), 0, 100)
```

- Si usaste el 50 % del presupuesto o menos, el score es **100**.
- Si usaste el 100 %, es **50**.
- Si usaste el 150 % o más, es **0**.
- Niveles: ≥ 80 **Excelente**, ≥ 55 **Bien**, ≥ 30 **Atención**, < 30 **Crítico**.

**Dólar oficial:**
- Se consulta `GET https://dolarapi.com/v1/dolares/oficial` (valor de venta) **desde el servidor**.
- La respuesta se guarda 1 hora y la consulta tiene un tiempo máximo de 3 s.
- Si la API falla, la app sigue funcionando y no muestra el total en USD.

**Semana:** de lunes a domingo, con la hora de Argentina (`America/Argentina/Buenos_Aires`).

---

## Seguridad

- Contraseñas guardadas con **bcrypt**, nunca en texto plano.
- La sesión es un **JWT dentro de una cookie `httpOnly`** con `SameSite=Lax` (y `Secure` en producción), así que el JavaScript del navegador no puede leer el token.
- **Consultas parametrizadas** (`$1, $2…`) en todo el backend: un buscador con `' OR 1=1 --` no devuelve nada.
- **Sin `innerHTML` con datos del usuario:** el frontend arma el DOM con `textContent`, así que un gasto con `<img onerror=…>` se muestra como texto y no se ejecuta.
- Las validaciones del cliente son solo ayuda: el servidor **vuelve a validar todo**.
- Cabeceras de seguridad: `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options` y `Referrer-Policy`.
- Si el email no existe, el login tarda lo mismo que con una contraseña incorrecta. Así no se puede averiguar qué emails están registrados midiendo el tiempo de respuesta.

---

## UX/UI

| Login | Panel de administración |
|---|---|
| ![Login](docs/capturas/login.png) | ![Admin](docs/capturas/admin.png) |

| Mobile | Alta de categoría |
|---|---|
| <img src="docs/capturas/dashboard-mobile.png" alt="Dashboard en mobile" width="260"> | ![Modal de categoría](docs/capturas/admin-categoria.png) |

- **Identidad:** el morado `#6719D1` del logo, con morado oscuro, magenta y lila. Header con onda y tarjetas con sombra suave.
- **Gráficos sin librerías:**
  - Anillo de score con `conic-gradient` animado con `@property`.
  - Barras por día con Flexbox, con la línea de límite diario.
  - Dona por categoría con `conic-gradient`.


---

## Estructura

```
├── server.js              # Express: API, páginas protegidas, estáticos, errores
├── api/index.js           # Entrada para Vercel
├── vercel.json
├── src/
│   ├── config.js          # Variables de entorno
│   ├── db.js              # PGlite (local) o pg (DATABASE_URL)
│   ├── schema.js          # CREATE TABLE + datos semilla
│   ├── auth.js            # JWT en cookie, requiereRol, protegerPagina, límite de login
│   ├── util.js            # Fechas AR, HttpError, validaciones
│   ├── reset.js           # npm run db:reset
│   └── routes/            # auth, gastos, resumen, admin
├── public/
│   ├── index.html         # Login / registro
│   ├── app.html           # Dashboard del usuario
│   ├── admin.html         # Panel de administración
│   ├── css/styles.css
│   ├── img/               # Logo (sin fondo) y favicon
│   └── js/                # common, login, app, admin
└── docs/capturas/
```
