# Instalar con Docker

Guía para levantar la Plataforma de Servicios Académicos en cualquier computadora o
servidor con Docker, sin instalar Python ni dependencias a mano.

## 1. Requisitos

- **Docker** con **Docker Compose**:
  - Windows o Mac: [Docker Desktop](https://www.docker.com/products/docker-desktop/).
  - Linux: Docker Engine y el plugin `docker compose`.
- **Git**, para descargar el proyecto (o descargarlo como ZIP desde GitHub).
- Internet en el servidor: la app consulta Google Scholar mediante SerpAPI, y el navegador
  descarga los estilos (Bootstrap) desde internet.

Para comprobar que Docker funciona:
```bash
docker compose version
```

## 2. Descargar y arrancar

```bash
git clone https://github.com/ChristopherArgenis/Plataforma-Servicios-academicos.git
cd Plataforma-Servicios-academicos
docker compose up -d --build
```

La primera vez tarda unos minutos, mientras descarga Python e instala las dependencias.
Después, abre en el navegador:

**http://localhost:3000**

Desde otra computadora de la misma red, usa la IP del servidor: `http://IP-DEL-SERVIDOR:3000`.

## 3. Crear el primer Super Admin

Una instalación nueva no tiene usuarios. Crea el Super Admin (rol 3) con:

```bash
docker compose exec app python crear_superadmin.py
```

Pide nombre, correo y contraseña. Si el correo ya tiene cuenta, la convierte en Super Admin.

## 4. Primer inicio de sesión (Super Admin)

1. Entra a http://localhost:3000 con el correo y la contraseña del paso 3.
2. La app pide la **clave de Google Scholar**. Antes de capturarla, pulsa **Ir a Configuración**.
3. En **Configuración**, pega la **clave de SerpAPI de la institución** (se obtiene en
   https://serpapi.com/manage-api-key) y pulsa **Probar y guardar**.
   - Todas las consultas a Google Scholar gastan búsquedas de **esa** cuenta.
   - La clave se guarda cifrada y nunca se muestra completa.
4. Regresa y captura tu clave de Google Scholar (el identificador de tu perfil).

Los detalles de cada pantalla están en los manuales de la carpeta `docs/manuales/`.

## 5. Dónde quedan los datos

Todo lo que debe conservarse vive en el **volumen** de Docker `datos`
(dentro del contenedor, en `/app/data`):

| Archivo | Contenido |
|---|---|
| `data.db` | Base de datos: usuarios, artículos, información del reporte y configuración |
| `secret_key` | Clave interna de sesiones y cifrado. **No la borres**: sin ella se pierde la clave de SerpAPI guardada |
| `reportes/` | PDF de los informes generados (solo los descarga su dueño) |

El volumen **sobrevive** a reinicios, actualizaciones y a `docker compose down`.
Solo se borra con `docker compose down -v`. **No uses `-v`** salvo que quieras empezar de cero.

## 6. Tareas comunes

| Para… | Comando |
|---|---|
| Ver si está corriendo | `docker compose ps` |
| Ver el registro (logs) | `docker compose logs -f` |
| Detener | `docker compose stop` |
| Volver a iniciar | `docker compose start` |
| Reiniciar | `docker compose restart` |
| Cambiar el puerto (p. ej. al 8080) | En `.env` junto a `docker-compose.yml`: `PUERTO=8080`, y luego `docker compose up -d` |

### Respaldar la base de datos
```bash
docker compose cp app:/app/data/data.db ./respaldo-data.db
docker compose cp app:/app/data/secret_key ./respaldo-secret_key
```
Guarda **ambos** archivos juntos.

### Usar una base de datos existente (`data.db` de otra instalación)
```bash
docker compose cp ./data.db app:/app/data/data.db
docker compose restart
```
Si la base viene con una clave de SerpAPI guardada, copia también su `secret_key`
(`docker compose cp ./secret_key app:/app/data/secret_key`); si no, el Super Admin solo tiene
que volver a capturar la clave en Configuración.

### Actualizar a una versión nueva
```bash
git pull
docker compose up -d --build
```
Los datos del volumen no se tocan.

## 7. Instalar en un servidor sin internet

En una computadora **con** internet, construye y exporta la imagen:
```bash
docker compose build
docker save plataforma-servicios-academicos:latest -o plataforma.tar
```
Copia `plataforma.tar` y la carpeta del proyecto al servidor, y ahí ejecuta:
```bash
docker load -i plataforma.tar
docker compose up -d --no-build
```
La app arranca sin internet, pero para importar artículos de Google Scholar el servidor sí
necesita salida a `serpapi.com`.

## 8. HTTPS (recomendado en producción)

El contenedor sirve HTTP en el puerto 3000. Para publicarlo con HTTPS, pon delante un proxy
inverso (Nginx, Apache, IIS o Caddy) con el certificado de la institución, y agrega en `.env`:
```
SESSION_COOKIE_SECURE=1
```
Con esa opción, la app **solo** funciona por `https://`.

## 9. Problemas frecuentes

| Síntoma | Solución |
|---|---|
| `port is already allocated` | El puerto 3000 está ocupado: cambia `PUERTO` en `.env`. |
| "No hay clave de SerpAPI configurada" | El Super Admin debe capturarla en **Configuración**. |
| "SerpAPI rechazó la clave" | Revisa la clave en serpapi.com (que esté activa y con búsquedas disponibles). |
| Se cerraron las sesiones y Configuración pide recapturar la clave | Se perdió o cambió `secret_key`. Restaura tu respaldo o vuelve a capturar la clave. |
| La página se ve sin estilos | La computadora que abre la página no tiene internet (los estilos vienen de una CDN). |
