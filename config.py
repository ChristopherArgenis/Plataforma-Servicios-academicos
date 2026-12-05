import logging
import os
import secrets

from dotenv import load_dotenv

# Determine the absolute path of the directory this script is in
basedir = os.path.abspath(os.path.dirname(__file__))

# Lee las variables del archivo .env (claves y configuración privada)
load_dotenv(os.path.join(basedir, '.env'))


def _secret_key():
    """Clave para firmar sesiones y cifrar la configuración.

    1. SECRET_KEY del entorno (.env), si existe.
    2. Si no, se lee del archivo SECRET_KEY_FILE (por defecto instance/secret_key);
       la primera vez se genera y se guarda ahí, así sobrevive a los reinicios
       (en Docker vive en el volumen de datos).
    """
    key = os.environ.get('SECRET_KEY')
    if key:
        return key
    path = os.environ.get('SECRET_KEY_FILE') or os.path.join(basedir, 'instance', 'secret_key')
    try:
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                saved = f.read().strip()
            if saved:
                return saved
        os.makedirs(os.path.dirname(path), exist_ok=True)
        key = secrets.token_hex(32)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(key)
        os.chmod(path, 0o600)
        logging.getLogger(__name__).warning("SECRET_KEY generada y guardada en %s", path)
        return key
    except OSError:
        logging.getLogger(__name__).warning(
            "No se pudo guardar SECRET_KEY: se usa una clave temporal (se pierde al reiniciar)."
        )
        return secrets.token_hex(32)


class Config:
    # Clave para firmar las sesiones (se define en .env)
    SECRET_KEY = _secret_key()

    # Base de datos: por defecto 'data.db' en la carpeta del proyecto
    SQLALCHEMY_DATABASE_URI = os.environ.get('DATABASE_URL') or (
        'sqlite:///' + os.path.join(basedir, 'data.db')
    )

    # Disable modification tracking to save memory (not necessary for most cases)
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    # Carpeta privada para los PDF generados (no es accesible desde el navegador)
    REPORTS_DIR = os.environ.get('REPORTS_DIR') or os.path.join(basedir, 'instance', 'reportes')

    # Cookies de sesión
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = 'Lax'
    SESSION_COOKIE_SECURE = os.environ.get('SESSION_COOKIE_SECURE') == '1'
