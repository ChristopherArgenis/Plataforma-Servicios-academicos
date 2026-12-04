# Plataforma-Servicios-Académicos

Aplicación web diseñada para facilitar la generación de reportes.

## Descripción

Este proyecto proporciona una aplicación web orientada a centralizar, organizar y optimizar los reportes anuales en un entorno web accesible.  
A medida que se desarrolla, se integrarán funcionalidades como gestión de usuarios, adquisición de artículos, generación de reportes y más.

## Instalación con Docker (recomendada)

```bash
docker compose up -d --build
docker compose exec app python crear_superadmin.py
```
Luego abre http://localhost:3000. Guía completa: **[DOCKER.md](DOCKER.md)**.

## Instalación sin Docker

Sigue los siguientes pasos para instalar y ejecutar el proyecto localmente:

## 1. Clona este repositorio

```bash
git clone https://github.com/ChristopherArgenis/Plataforma-Servicios-academicos.git
cd Plataforma-Servicios-academicos
```
# 2. Instala las dependencias necesarias:
```bash
pip install -r requirements.txt
```

# 3. Configura las claves privadas (archivo `.env`)
Copia `.env.example` como `.env` y llena los valores. Este archivo **no** se sube a GitHub.
```bash
cp .env.example .env        # En Windows: copy .env.example .env
```
- `SECRET_KEY`: genera una con `python -c "import secrets; print(secrets.token_hex(32))"`

### Clave de SerpAPI de la institución
El **Super Admin** (rol 3) captura la clave de SerpAPI de la institución en
**Panel > Configuración**. Las consultas a Google Scholar gastan búsquedas de esa cuenta.
- La clave se prueba con SerpAPI antes de guardarse (sin gastar búsquedas) y se guarda cifrada.
- No hay clave de respaldo: mientras el Super Admin no capture una, no se pueden consultar artículos.
- Si cambias la `SECRET_KEY`, la clave guardada ya no se puede leer: vuelve a capturarla.

La base de datos `data.db` tampoco se sube al repositorio: se queda solo en tu equipo o servidor.

Para crear el primer Super Admin (o convertir una cuenta existente): `python crear_superadmin.py`

# 4. Iniciar la aplicación ejecutando el archivo principal del proyecto.
```
python app.py
```

El modo de depuración está apagado por defecto. Para activarlo solo en tu computadora: `FLASK_DEBUG=1 python app.py`.

# Pruebas
```bash
pytest
```
Usan una base de datos temporal: no tocan tu `data.db`.
