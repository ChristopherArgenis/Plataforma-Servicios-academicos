"""Carga datos de EJEMPLO (ficticios) para tomar las capturas de los manuales.

NO usar en producción: agrega usuarios y registros inventados.
    python docs/manuales/generar/datos_demo.py
"""
import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..")))

from app import app  # noqa: E402
from models import db  # noqa: E402
from models.user import (  # noqa: E402
    ArticuloInforme, Articles, Articles_Keys, Cliente, Comision, ComiteJurado, Congreso, Curso,
    Distincion, Divulgacion, Estancia, Estudiante, Evento, Financiamiento, InformationAcademic,
    Libro, Logro, Patente, Relevantes, Usuario, Vinculacion,
)
from services import settings_service  # noqa: E402

PASSWORD = "Demo12345"
YEAR = datetime.now().year

USUARIOS = [
    # (rol, nombre, correo, clave Scholar, afiliación, citas)
    (3, "Dra. Sofía Ramírez Castillo", "superadmin@ejemplo.edu.mx", "DEMO_SUPER01", "Instituto de Ciencias Ejemplo", 2140),
    (2, "Mtro. Luis Hernández Ortega", "admin@ejemplo.edu.mx", "DEMO_ADMIN01", "Instituto de Ciencias Ejemplo", 310),
    (1, "Dr. Carlos Méndez Ruiz", "investigador@ejemplo.edu.mx", "DEMO_INVEST1", "Departamento de Materiales, Instituto de Ciencias Ejemplo", 1287),
    (0, "Ana Torres Vega", "ana.torres@ejemplo.edu.mx", None, None, 0),
]

TEMAS = ["nanopartículas de óxido de zinc", "películas delgadas de nitruro de galio",
         "catalizadores de níquel soportados", "grafeno dopado con nitrógeno",
         "celdas solares de perovskita", "adsorción de hidrógeno en silicio",
         "sensores de gas basados en óxidos metálicos", "recubrimientos anticorrosivos"]
FORMAS = ["Estudio por primeros principios de {t}", "Síntesis y caracterización de {t}",
          "Propiedades ópticas y electrónicas de {t}", "Efecto de la temperatura en {t}"]
REVISTAS = ["Applied Surface Science", "Journal of Materials Chemistry", "Thin Solid Films",
            "Revista Mexicana de Física", "Materials Letters"]


def get_or_create_cliente(rol, nombre, email):
    c = Cliente.query.filter_by(email=email).first()
    if not c:
        c = Cliente(nombre=nombre, email=email)
        c.set_password(PASSWORD)
        db.session.add(c)
    c.rol = rol
    db.session.flush()
    return c


def articulos_de(perfil, n, semilla):
    filas = []
    for i in range(n):
        t = TEMAS[(i + semilla) % len(TEMAS)]
        titulo = FORMAS[(i * 3 + semilla) % len(FORMAS)].format(t=t)
        titulo = titulo[0].upper() + titulo[1:]
        year = YEAR - (i // 3)
        filas.append((f"{perfil}:{i:03d}", titulo, year))
    return filas


def main():
    with app.app_context():
        db.create_all()
        clientes = {}
        for rol, nombre, email, clave, afil, citas in USUARIOS:
            c = get_or_create_cliente(rol, nombre, email)
            clientes[rol] = c
            if clave and not db.session.get(Usuario, c.id):
                db.session.add(Usuario(id=c.id, profile_id=clave, affilition=afil, cited_by=citas))
                for k, (cid, titulo, year) in enumerate(articulos_de(clave, 24 if rol == 1 else 9, rol)):
                    db.session.add(Articles_Keys(title=titulo, id_Articles=cid, year=year, profile_id=clave))
        db.session.commit()

        inv = clientes[1]
        cid = inv.id
        if not InformationAcademic.query.filter_by(cliente_id=cid).first():
            db.session.add(InformationAcademic(cliente_id=cid, sni="II", pride="C",
                                               departamento="Materiales Avanzados", categoria="Titular B"))
        for rol in (2, 3):
            c = clientes[rol]
            if not InformationAcademic.query.filter_by(cliente_id=c.id).first():
                db.session.add(InformationAcademic(cliente_id=c.id, sni="I", pride="B",
                                                   departamento="Física Teórica", categoria="Asociado C"))

        perfil = db.session.get(Usuario, cid).profile_id
        detalle = articulos_de(perfil, 24, 1)
        if not Articles.query.filter(Articles.id_Articles.like(f"{perfil}:%")).first():
            for i, (aid, titulo, year) in enumerate(detalle[:5]):
                db.session.add(Articles(id_Articles=aid, title=titulo,
                                        authors="C. Méndez-Ruiz, L. Herrera, M. Quintana",
                                        journal=REVISTAS[i % len(REVISTAS)], volume=40 + i,
                                        pages=f"{100 + i * 11}-{108 + i * 11}", year=year))
        if not Relevantes.query.filter_by(cliente_id=cid).first():
            for i, (aid, titulo, year) in enumerate(detalle[3:6]):
                db.session.add(Relevantes(cliente_id=cid, id_Articles=aid, title=titulo,
                                          authors="C. Méndez-Ruiz, L. Herrera, M. Quintana",
                                          journal=REVISTAS[(i + 2) % len(REVISTAS)], volume=30 + i,
                                          pages=f"{200 + i * 9}-{207 + i * 9}", year=year))

        if not Libro.query.filter_by(cliente_id=cid).first():
            db.session.add_all([
                Libro(cliente_id=cid, libros_cientificos="Fundamentos de ciencia de materiales",
                      capitulos_libro="Cap. 4: Defectos puntuales en semiconductores"),
                ArticuloInforme(cliente_id=cid, titulo="Modelado de sensores de gas con DFT",
                                nivel="maestria", nombre_estudiante="Laura Pérez Gil",
                                institucion="Instituto de Ciencias Ejemplo", estatus="en proceso"),
                Curso(cliente_id=cid, materia="Física del Estado Sólido", nivel="posgrado",
                      periodo="2026-1", institucion="Instituto de Ciencias Ejemplo",
                      programas="Maestría en Ciencias de Materiales"),
                ComiteJurado(cliente_id=cid, nivel_academico="doctorado",
                             programa_posgrado="Doctorado en Nanociencias",
                             participacion="Comité - tesis", titulo_tesis="Catálisis con nanopartículas de níquel",
                             nombre_estudiante="Jorge Salas Ríos"),
                Estudiante(cliente_id=cid, nombre="Mariana López Díaz", actividad="servicio",
                           procedencia="Universidad Ejemplo del Norte",
                           titulo_proyecto="Caracterización de películas delgadas"),
                Congreso(cliente_id=cid, titulo="Adsorción de H2 en silicano dopado",
                         autores="C. Méndez-Ruiz, M. López", nombre="Congreso Nacional de Física",
                         lugar="Mérida, Yucatán", fechas=f"{YEAR}-10-06 al {YEAR}-10-10", ponente="C. Méndez-Ruiz"),
                Evento(cliente_id=cid, tipo="seminarios", nombre="Seminario de Nanomateriales",
                       num_ponentes=6, num_asistentes=85),
                Divulgacion(cliente_id=cid, tipo_actividad="articulo", autores="C. Méndez-Ruiz",
                            revista="Revista Ciencia para Todos", tipo_evento="", modalidad="presencial"),
                Estancia(cliente_id=cid, tipo="estancia", nombre="Dr. Hiroshi Tanaka", origen="internacional",
                         institucion="Universidad de Tohoku", fechas=f"{YEAR}-06-01 al {YEAR}-06-30"),
                Financiamiento(cliente_id=cid, titulo="Materiales 2D para almacenamiento de energía",
                               fuente="Consejo Nacional de Ciencia (convocatoria ejemplo)",
                               clasificado="Aplicado", indole="infraestructura",
                               participantes=json.dumps([
                                   {"nombre": "C. Méndez-Ruiz", "tipo": "academico", "institucion": "ICE"},
                                   {"nombre": "Laura Pérez Gil", "tipo": "estudiante", "institucion": "ICE"}])),
                Patente(cliente_id=cid, contenido="Solicitud MX/a/2026/000123: sensor de gas de bajo consumo."),
                Comision(cliente_id=cid, contenido="Comisión dictaminadora del Departamento de Materiales."),
                Vinculacion(cliente_id=cid, contenido="Convenio de colaboración con Industrias Ejemplo S.A."),
                Distincion(cliente_id=cid, contenido="Premio estatal de investigación científica 2026."),
                Logro(cliente_id=cid, contenido="Primer prototipo funcional de sensor de hidrógeno del grupo."),
            ])

        settings_service.guardar_serpapi_key("d3m0" + "0" * 56 + "A1B2", clientes[3].id, verificar=False)
        db.session.commit()
        print("Datos de ejemplo cargados. Contraseña de todas las cuentas:", PASSWORD)


if __name__ == "__main__":
    main()
