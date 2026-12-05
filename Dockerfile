# Plataforma de Servicios Académicos
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Dependencias primero (se reutilizan entre versiones si no cambian)
COPY requirements.txt .
RUN pip install -r requirements.txt

# Código de la aplicación
COPY . .

# Todos los datos que deben persistir viven en /app/data (volumen):
#   data.db (base de datos), secret_key (clave de sesión) y reportes/ (PDF)
ENV DATABASE_URL=sqlite:////app/data/data.db \
    SECRET_KEY_FILE=/app/data/secret_key \
    REPORTS_DIR=/app/data/reportes \
    HOST=0.0.0.0 \
    PORT=3000

# Usuario sin privilegios
RUN useradd --create-home --uid 1000 plataforma \
    && mkdir -p /app/data \
    && chown -R plataforma:plataforma /app/data
USER plataforma

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3000/', timeout=4)" || exit 1

CMD ["waitress-serve", "--host=0.0.0.0", "--port=3000", "--threads=8", "app:app"]
