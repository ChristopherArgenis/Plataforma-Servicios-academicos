# Manuales de usuario

| Manual | Para quién |
|---|---|
| [Manual_Investigador.pdf](Manual_Investigador.pdf) | Investigadores y académicos (rol 1): registro, inicio de sesión, clave de Google Scholar, Adquisición, Información, los 14 pasos del Reporte, Informe Anual y PDF. |
| [Manual_Administrador.pdf](Manual_Administrador.pdf) | Administradores (rol 2): Administración de cuentas (Clientes) y vínculos con Google Scholar (Usuarios). |
| [Manual_SuperAdmin.pdf](Manual_SuperAdmin.pdf) | Super Admin (rol 3): instalación con Docker, primer Super Admin, Configuración de la clave de SerpAPI, aprobar cuentas, roles, respaldos. |

Las capturas usan **datos de ejemplo** (personas y artículos ficticios).

## Volver a generarlos

Los manuales se generan con capturas reales de la aplicación (carpeta `generar/`):

```bash
# 1. App con datos de ejemplo (usa una instalación de prueba, NO la de producción)
docker compose up -d --build
docker compose exec app python crear_superadmin.py --nombre "Dra. Sofía Ramírez" --email superadmin@ejemplo.edu.mx --password Demo12345
docker compose exec -T app python - < docs/manuales/generar/datos_demo.py

# 2. Generar los PDF (requiere Node.js 18+, Playwright y pdftoppm/pdftotext de poppler-utils)
npm i playwright && npx playwright install chromium
node docs/manuales/generar/manuales.js http://localhost:3000 docs/manuales
```
