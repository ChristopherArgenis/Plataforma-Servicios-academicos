"""Crea el primer Super Admin (rol 3) o promueve una cuenta existente.

Uso normal (pide los datos en pantalla):
    python crear_superadmin.py

Con Docker:
    docker compose exec app python crear_superadmin.py

Sin preguntas (p. ej. en un script):
    python crear_superadmin.py --nombre "Nombre" --email correo@inst.mx --password "..."
"""
import argparse
import getpass
import re
import sys

from app import app
from models import db
from models.user import Cliente

ROL_SUPERADMIN = 3
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def pedir(texto, valor=None):
    while not valor:
        valor = input(texto).strip()
    return valor


def main():
    parser = argparse.ArgumentParser(description="Crea o promueve un Super Admin.")
    parser.add_argument("--nombre")
    parser.add_argument("--email")
    parser.add_argument("--password")
    args = parser.parse_args()

    email = pedir("Correo del Super Admin: ", args.email).lower()
    if not EMAIL_RE.match(email):
        sys.exit("El correo no es válido.")

    with app.app_context():
        cliente = Cliente.query.filter_by(email=email).first()
        if cliente:
            cliente.rol = ROL_SUPERADMIN
            db.session.commit()
            print(f"Listo: la cuenta {email} ahora es Super Admin.")
            return

        nombre = pedir("Nombre completo: ", args.nombre)
        if Cliente.query.filter_by(nombre=nombre).first():
            sys.exit("Ya existe una cuenta con ese nombre.")
        password = args.password
        while not password:
            password = getpass.getpass("Contraseña (mínimo 8 caracteres): ")
            if len(password) < 8:
                print("Muy corta.")
                password = None
            elif password != getpass.getpass("Repite la contraseña: "):
                print("No coinciden.")
                password = None

        cliente = Cliente(nombre=nombre, email=email, rol=ROL_SUPERADMIN)
        cliente.set_password(password)
        db.session.add(cliente)
        db.session.commit()
        print(f"Listo: Super Admin creado ({email}). Ya puede iniciar sesión.")


if __name__ == "__main__":
    main()
