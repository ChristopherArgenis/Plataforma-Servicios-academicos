/*
 * Genera los manuales en PDF (Investigador, Administrador y Super Admin) a partir
 * de la aplicación en ejecución, con capturas reales y tarjetas con flechas.
 *
 * Requisitos: Node.js 18+ y Playwright (npm i playwright && npx playwright install chromium)
 * Uso:
 *   1. Levanta la app con datos de ejemplo (ver README.md de esta carpeta).
 *   2. node docs/manuales/generar/manuales.js http://localhost:3000
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const SALIDA = path.resolve(process.argv[3] || path.join(__dirname, '..'));
const TMP = path.join(SALIDA, '.capturas');
const CDN_LOCAL = process.env.CDN_LOCAL; // solo para entornos sin acceso a las CDN
const PASS = 'Demo12345';
const CUENTA = {
  inv: 'investigador@ejemplo.edu.mx',
  adm: 'admin@ejemplo.edu.mx',
  sup: 'superadmin@ejemplo.edu.mx',
  pend: 'ana.torres@ejemplo.edu.mx',
};
const VW = 1280, VH = 800;

fs.mkdirSync(TMP, { recursive: true });

// ---------------------------------------------------------------- navegador

async function rutasLocales(page) {
  if (!CDN_LOCAL) return;
  await page.route(/https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (route) => {
    const u = new URL(route.request().url());
    let full = null;
    if (u.hostname === 'fonts.googleapis.com' && u.pathname === '/icon') {
      full = path.join(CDN_LOCAL, 'material-icons/package/iconfont/filled.css');
    } else if (u.hostname.startsWith('fonts.') && /material-icons/.test(u.pathname)) {
      full = path.join(CDN_LOCAL, 'material-icons/package/iconfont', path.basename(u.pathname));
    } else if (!u.hostname.startsWith('fonts.')) {
      const m = u.pathname.replace(/^\/npm\//, '/').slice(1).match(/^((?:@[^/]+\/)?[^@/]+)@([^/]+)(\/.*)?$/);
      if (m) full = path.join(CDN_LOCAL, (m[1] + '@' + m[2]).replace(/[/@]/g, '_'), 'package', m[3] || '/dist/htmx.min.js');
    }
    if (!full || !fs.existsSync(full)) return route.abort();
    const ext = path.extname(full);
    const type = { '.css': 'text/css', '.js': 'application/javascript', '.woff2': 'font/woff2', '.woff': 'font/woff' }[ext] || 'application/octet-stream';
    return route.fulfill({ status: 200, contentType: type, body: fs.readFileSync(full) });
  });
}

async function nuevaPagina(browser) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await rutasLocales(page);
  page.on('dialog', (d) => d.accept());
  return page;
}

async function entrar(browser, quien) {
  const page = await nuevaPagina(browser);
  await page.goto(BASE + '/');
  await page.fill('#loginEmail', CUENTA[quien]);
  await page.fill('#loginPassword', PASS);
  await page.fill('#loginConfirmPassword', PASS);
  await page.click('#loginButton');
  await page.waitForLoadState('networkidle');
  return page;
}

async function ir(page, ruta) {
  await page.goto(BASE + ruta);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
}

async function irPaso(page, n) {
  await page.setViewportSize({ width: VW, height: VH });
  await ir(page, '/Panel/Report');
  await page.waitForTimeout(500);
  for (let i = 1; i < n; i++) { await page.click('#btnSiguiente'); await page.waitForTimeout(120); }
  await page.waitForTimeout(300);
}

// ---------------------------------------------------------------- capturas

async function caja(page, sel) {
  const [s, nth] = Array.isArray(sel) ? sel : [sel, 0];
  const loc = page.locator(s).nth(nth);
  if (!(await loc.count())) throw new Error('No se encontró: ' + s);
  const b = await loc.boundingBox();
  if (!b) throw new Error('No visible: ' + s);
  return b;
}

function union(boxes) {
  const x1 = Math.min(...boxes.map((b) => b.x)), y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.width)), y2 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/**
 * region: 'viewport' | { sel: [selectores], ancho: selector (usa su ancho), pad, maxH }
 * notas:  [{ sel, t: título, d: descripción }]
 */
async function capturar(page, id, region, notas, vw = VW) {
  let clip;
  if (region !== 'viewport' && region.vw) vw = region.vw;
  await page.setViewportSize({ width: vw, height: VH });
  await page.waitForTimeout(200);
  if (region === 'viewport') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    clip = { x: 0, y: 0, width: vw, height: VH };
  } else {
    const pad = region.pad ?? 16;
    const medir = async () => {
      let u = union(await Promise.all(region.sel.map((s) => caja(page, s))));
      if (region.ancho) { const a = await caja(page, region.ancho); u = { ...u, x: a.x, width: a.width }; }
      return u;
    };
    let u = await medir();
    const scroll = await page.evaluate(() => window.scrollY);
    const alto = Math.min(u.height, region.maxH || 1e9);
    await page.setViewportSize({ width: vw, height: Math.max(VH, Math.ceil(alto + pad * 2 + 10)) });
    await page.waitForTimeout(150);
    u = await medir();
    await page.evaluate((y) => window.scrollBy(0, y), u.y - pad);
    await page.waitForTimeout(250);
    u = await medir();
    clip = {
      x: Math.max(0, u.x - pad), y: Math.max(0, u.y - pad),
      width: Math.min(vw, u.width + pad * 2), height: Math.min(alto + pad * 2, (await page.viewportSize()).height),
    };
    if (clip.x + clip.width > vw) clip.width = vw - clip.x;
    void scroll;
  }
  const marcas = [];
  for (const n of notas) {
    const b = await caja(page, n.sel);
    marcas.push({ t: n.t, d: n.d, x: b.x - clip.x, y: b.y - clip.y, w: b.width, h: b.height });
  }
  const archivo = path.join(TMP, id + '.png');
  await page.screenshot({ path: archivo, clip });
  await page.setViewportSize({ width: VW, height: VH });
  return { tipo: 'pantalla', id, img: archivo, w: clip.width, h: clip.height, marcas };
}

// ---------------------------------------------------------------- recorrido

async function tomarCapturas() {
  const browser = await chromium.launch();
  const C = {};
  const N = (sel, t, d) => ({ sel, t, d });

  // ---------- Acceso (sin sesión)
  let p = await nuevaPagina(browser);
  await ir(p, '/');
  await p.click('#registerTab');
  await p.fill('#name', 'Ana Torres Vega');
  await p.fill('#registerEmail', 'ana.torres@ejemplo.edu.mx');
  await p.fill('#registerPassword', 'MiClave2026');
  await p.fill('#registerConfirmPassword', 'MiClave2026');
  C.registro = await capturar(p, 'registro', { sel: ['#loginTab', '#registerButton'], pad: 30, vw: 900 }, [
    N('#registerTab', 'Pestaña «Registrarse»', 'Ábrela si todavía no tienes cuenta.'),
    N('#name', 'Nombre completo', 'Escríbelo como aparece en tus publicaciones. Debe ser único.'),
    N('#registerEmail', 'Correo', 'Será tu usuario para iniciar sesión.'),
    N('#registerPassword', 'Contraseña', 'Usa una contraseña segura. El ojo 👁 la muestra u oculta.'),
    N('#registerConfirmPassword', 'Confirmar contraseña', 'Repítela. Si no coincide, el botón no se activa.'),
    N('#registerButton', 'Crear Cuenta', 'Envía la solicitud. Un Super Admin debe aprobarla antes de poder entrar.'),
  ]);

  await p.click('#loginTab');
  await p.fill('#loginEmail', CUENTA.inv);
  await p.fill('#loginPassword', PASS);
  await p.fill('#loginConfirmPassword', PASS);
  C.login = await capturar(p, 'login', { sel: ['#loginTab', '#loginButton'], pad: 30, vw: 900 }, [
    N('#loginTab', 'Pestaña «Iniciar Sesión»', 'Es la que aparece al abrir la página.'),
    N('#loginEmail', 'Correo', 'El correo con el que te registraste.'),
    N('#loginPassword', 'Contraseña', 'Tu contraseña. El botón del ojo la muestra para revisarla.'),
    N('#loginConfirmPassword', 'Confirmar contraseña', 'Escríbela otra vez: es una verificación contra errores de tecleo.'),
    N('#loginButton', 'Iniciar Sesión', 'Se activa cuando ambas contraseñas coinciden.'),
  ]);

  p = await nuevaPagina(browser);
  await ir(p, '/');
  await p.fill('#loginEmail', CUENTA.pend); await p.fill('#loginPassword', PASS); await p.fill('#loginConfirmPassword', PASS);
  await p.click('#loginButton'); await p.waitForLoadState('networkidle');
  C.pendiente = await capturar(p, 'pendiente', { sel: ['.alert', '#loginButton'], pad: 30, vw: 900 }, [
    N('.alert', 'Cuenta aún no aprobada', 'Tu registro existe, pero todavía no tiene permisos. Pide al Super Admin que te asigne el rol de usuario.'),
  ]);

  // ---------- Investigador
  p = await entrar(browser, 'inv');
  C.panel = await capturar(p, 'panel', 'viewport', [
    N('label[for="vbtn-radio1"]', 'Adquisición', 'Tus artículos de Google Scholar: buscar, actualizar y elegir.'),
    N('label[for="vbtn-radio2"]', 'Información', 'Tus datos académicos: SNI, PRIDE, departamento y categoría.'),
    N('label[for="vbtn-radio4"]', 'Informe Anual', 'Revisión de todo lo capturado, organizado por secciones.'),
    N('label[for="vbtn-radio3"]', 'Reporte', 'Captura en 14 pasos y generación del PDF.'),
    N('text=Bienvenido', 'Tu nombre y rol', 'Confirma con qué cuenta entraste (Investigador, Administrador o Super Admin).'),
    N('button:has-text("Salir")', 'Salir', 'Cierra tu sesión. Úsalo siempre en equipos compartidos.'),
  ]);

  await p.selectOption('#yearSelect', '2025');
  await p.fill('#tituloSearch', 'Síntesis');
  C.adqBusqueda = await capturar(p, 'adq_busqueda', { sel: ['#yearSelect', 'input[name="keys[]"] >> nth=4'], ancho: '#main-content', pad: 8 }, [
    N('#yearSelect', 'Año', 'Filtra por año de publicación. «Todos» muestra todos los años.'),
    N('#tituloSearch', 'Buscar por título', 'Escribe el inicio del título del artículo.'),
    N('button:has-text("Buscar")', 'Buscar', 'Aplica los filtros de año y título.'),
    N('button:has-text("Reiniciar")', 'Reiniciar', 'Quita los filtros y muestra la lista completa.'),
    N('#btnOpenUpdateModal', 'Actualizar', 'Vuelve a descargar tus artículos desde Google Scholar.'),
    N('#select_all', 'Seleccionar todos', 'Marca o desmarca todos los artículos de la lista.'),
    N(['input[name="keys[]"]', 1], 'Casilla de cada artículo', 'Marca los artículos con los que vas a trabajar.'),
  ]);

  const casillas = p.locator('input[name="keys[]"]');
  for (const n of [20, 21, 22]) await casillas.nth(n).check();
  C.adqAcciones = await capturar(p, 'adq_acciones', { sel: ['input[name="keys[]"] >> nth=17', 'button:has-text("Adquirir Seleccionados")'], ancho: '#main-content', pad: 8 }, [
    N(['input[name="keys[]"]', 21], 'Artículos marcados', 'Las casillas marcadas indican tu selección.'),
    N('#btnRelevantes', 'Relevantes', 'Guarda tus 3 artículos más importantes. Debes marcar exactamente 3.'),
    N('button:has-text("Adquirir Seleccionados")', 'Adquirir Seleccionados', 'Descarga la ficha completa (autores, revista, volumen, páginas) de los artículos marcados.'),
  ]);

  await p.click('#btnRelevantes'); await p.waitForTimeout(700);
  C.modalRelevantes = await capturar(p, 'modal_relevantes', { sel: ['#modalRelevantes .modal-content'], pad: 24 }, [
    N('#modalRelevantes .modal-body', 'Confirmación', 'Revisa que sean los 3 artículos correctos.'),
    N('#btnConfirmarRelevantes', 'Guardar', 'Los guarda como «Artículos Más Importantes» del informe (sección 12).'),
    N('#modalRelevantes button:has-text("Cancelar")', 'Cancelar', 'Cierra sin guardar.'),
  ]);
  await p.keyboard.press('Escape'); await p.waitForTimeout(500);

  await p.click('#btnOpenUpdateModal'); await p.waitForTimeout(700);
  C.modalActualizar = await capturar(p, 'modal_actualizar', { sel: ['#confirmUpdateModal .modal-content'], pad: 24 }, [
    N('#confirmUpdateModal .modal-body', 'Qué hace', 'Descarga de nuevo tu lista de artículos desde Google Scholar (consume búsquedas de la cuenta de SerpAPI).'),
    N('#formUpdateTable button', 'Actualizar', 'Confirma la descarga. Puede tardar unos segundos.'),
    N('#confirmUpdateModal button:has-text("Cancelar")', 'Cancelar', 'Cierra sin hacer cambios.'),
  ]);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);

  await ir(p, '/Key');
  await p.fill('#scholarKey', 'AbCdEfGAAAAJ');
  C.clave = await capturar(p, 'clave_scholar', { sel: ['.form-container'], pad: 40 }, [
    N('#scholarKey', 'Clave de Google Scholar', 'Es el identificador de tu perfil: en la dirección de tu perfil, el texto después de «user=». Ej.: scholar.google.com/citations?user=AbCdEfGAAAAJ'),
    N('#scholarForm button[type=submit]', 'Enviar', 'Vincula tu perfil y descarga tus artículos. Solo se hace una vez.'),
  ]);

  await ir(p, '/Panel/Info?view=form');
  C.info1 = await capturar(p, 'info_1', { sel: ['h4:has-text("Informe Anual")', '#pride_4'], ancho: '#main-content', pad: 8 }, [
    N('#userNameDisplay', 'Nombre del académico', 'Tal como aparecerá en el informe.'),
    N('#btnEditName', 'Editar nombre', 'Permite corregir tu nombre.'),
    N('h6:has-text("SNI")', 'Nivel SNI', 'Selecciona tu nivel en el Sistema Nacional de Investigadores.'),
    N('h6:has-text("PRIDE")', 'Nivel PRIDE', 'Selecciona tu nivel de estímulos PRIDE.'),
  ]);
  C.info2 = await capturar(p, 'info_2', { sel: ['h6:has-text("Departamento")', 'button:has-text("Guardar Información")'], ancho: '#main-content', pad: 8 }, [
    N('h6:has-text("Departamento")', 'Departamento', 'Elige el departamento al que perteneces.'),
    N('h6:has-text("Categoría y Nivel")', 'Categoría y nivel', 'Elige tu categoría (Asociado o Titular) y nivel (A, B o C).'),
    N('button:has-text("Guardar Información")', 'Guardar Información', 'Guarda los cambios. Estos datos encabezan tu informe.'),
  ]);

  await ir(p, '/Panel/Informe');
  C.informe = await capturar(p, 'informe', { sel: ['h3:has-text("Informe Anual")', 'text=solo lectura'], ancho: '#main-content', pad: 12 }, [
    N('h3:has-text("Informe Anual")', 'Informe Anual', 'Vista de revisión, solo lectura: aquí no se edita nada.'),
    N('button:has-text("1. Producción Científica")', 'Secciones', 'Cada sección se abre con un clic y muestra lo que capturaste.'),
    N('button:has-text("5. Descripciones y Logros")', 'Descripciones y logros', 'Patentes, comisiones, vinculación, distinciones y logros.'),
    N('h6:has-text("Documento Final")', 'Documento final', 'El PDF se genera en el último paso de «Reporte».'),
    N('h6:has-text("Continuar Editando")', 'Continuar editando', 'Para corregir algo, vuelve a «Reporte» o «Información».'),
  ]);
  await p.click('button:has-text("1. Producción Científica")'); await p.waitForTimeout(600);
  C.informeAbierto = await capturar(p, 'informe_abierto', { sel: ['button:has-text("1. Producción Científica")', 'button:has-text("2. Docencia")'], ancho: '#main-content', pad: 8 }, [
    N('button:has-text("1. Producción Científica")', 'Sección abierta', 'Haz clic de nuevo para cerrarla.'),
    N('text=Artículos Relevantes', 'Artículos relevantes', 'Los 3 artículos que guardaste con el botón «Relevantes».'),
    N('text=Libros y Capítulos', 'Datos capturados', 'Todo lo que llenaste en los pasos del Reporte.'),
  ]);

  // Reporte: vista general
  await irPaso(p, 1);
  C.reporte = await capturar(p, 'reporte', { sel: ['button:has-text("Información General")', '#step-14'], ancho: '#main-content', pad: 8 }, [
    N('button:has-text("Información General")', 'Información General', 'Tus datos de investigador. Se abre y cierra con un clic.'),
    N('text=Información Académica', 'Información académica', 'SNI, PRIDE, departamento y categoría (se editan en «Información»).'),
    N('#step-1', 'Paso actual', 'El círculo oscuro indica en qué paso estás.'),
    N('#step-8', 'Barra de pasos', 'Son 14 pasos. Los que ya recorriste se marcan en verde.'),
    N('#step-14', 'Finalizar', 'Último paso: generar el PDF del informe.'),
  ]);

  const enPaso = (n) => (s) => `#paso${n} ${s}`;
  const navegacion = [
    N('#btnAnterior', 'Anterior', 'Regresa al paso previo.'),
    N('#btnSiguiente', 'Siguiente', 'Avanza al siguiente paso. No guarda: usa antes «Guardar».'),
  ];

  // Paso 1
  await irPaso(p, 1); let q = enPaso(1);
  await p.fill(q('input[name="librosCientificos[]"]'), 'Fundamentos de ciencia de materiales');
  await p.fill(q('input[name="capitulosLibro[]"]'), 'Cap. 4: Defectos puntuales en semiconductores');
  C.paso1 = await capturar(p, 'paso1', { sel: ['#paso1', '#btnSiguiente'], pad: 8 }, [
    N(q('input[name="librosCientificos[]"]'), 'Libro científico', 'Título del libro publicado en el periodo.'),
    N(q('input[name="capitulosLibro[]"]'), 'Capítulo de libro', 'Capítulo publicado (título y páginas).'),
    N('#btnAddBook', 'Agregar Otro', 'Añade otra fila para otro libro o capítulo.'),
    N('#btnSaveLibros', 'Guardar Cambios', 'Guarda este paso. Aparece un aviso de confirmación.'),
    ...navegacion,
  ]);

  // Paso 2
  await irPaso(p, 2); q = enPaso(2);
  await p.fill(q('input[name="tituloTesis3[]"]'), 'Modelado de sensores de gas con DFT');
  await p.selectOption(q('select[name="grado3[]"]'), { index: 2 });
  await p.fill(q('input[name="estudiante3[]"]'), 'Laura Pérez Gil');
  await p.fill(q('input[name="institucion3[]"]'), 'Instituto de Ciencias Ejemplo');
  await p.selectOption(q('select[name="estatus3[]"]'), { index: 1 });
  C.paso2 = await capturar(p, 'paso2', { sel: ['#paso2', '#btnSiguiente'], pad: 8 }, [
    N(q('input[name="tituloTesis3[]"]'), 'Título de la tesis', 'Tesis que diriges o dirigiste.'),
    N(q('select[name="grado3[]"]'), 'Grado', 'Licenciatura, Maestría o Doctorado.'),
    N(q('input[name="estudiante3[]"]'), 'Estudiante', 'Nombre completo del tesista.'),
    N(q('input[name="institucion3[]"]'), 'Institución', 'Donde se inscribe la tesis.'),
    N(q('select[name="estatus3[]"]'), 'Estatus', 'En curso, Completada o Pendiente.'),
    N('#btnAddTesis', 'Agregar Tesis', 'Añade otra tesis.'),
    N(q('button:has-text("Guardar Cambios")'), 'Guardar Cambios', 'Guarda las tesis de este paso.'),
  ]);

  // Paso 3
  await irPaso(p, 3); q = enPaso(3);
  await p.fill(q('input[name="materia4[]"]'), 'Física del Estado Sólido');
  await p.selectOption(q('select[name="nivel4[]"]'), { index: 2 });
  await p.fill(q('input[name="periodo4[]"]'), '2026-1');
  await p.fill(q('input[name="institucion4[]"]'), 'Instituto de Ciencias Ejemplo');
  await p.fill(q('input[name="programas4[]"]'), 'Maestría en Ciencias de Materiales');
  C.paso3 = await capturar(p, 'paso3', { sel: ['#paso3', '#btnSiguiente'], pad: 8 }, [
    N(q('input[name="materia4[]"]'), 'Materia', 'Nombre del curso impartido.'),
    N(q('select[name="nivel4[]"]'), 'Nivel', 'Licenciatura o Posgrado.'),
    N(q('input[name="periodo4[]"]'), 'Período', 'Semestre o ciclo, p. ej. 2026-1.'),
    N(q('input[name="institucion4[]"]'), 'Institución', 'Donde se impartió.'),
    N(q('input[name="programas4[]"]'), 'Programas', 'Programa(s) académico(s) al que pertenece.'),
    N('#btnAddCurso', 'Agregar Curso', 'Añade otro curso.'),
    N(q('button:has-text("Guardar Cambios")'), 'Guardar Cambios', 'Guarda los cursos.'),
  ]);

  // Paso 4: Comités y jurados / Estudiantes
  await irPaso(p, 4); q = enPaso(4);
  await p.check(q('input[type=radio][id^="tipoPartComite"]'));
  await p.selectOption(q('select[name="nivelAcademico[]"]'), { index: 3 });
  await p.fill(q('input[name="programaPosgrado[]"]'), 'Doctorado en Nanociencias');
  await p.fill(q('input[name="tituloTesisComite[]"]'), 'Catálisis con nanopartículas de níquel');
  await p.fill(q('input[name="estudianteComite[]"]'), 'Jorge Salas Ríos');
  C.paso4a = await capturar(p, 'paso4a', { sel: ['#paso4 h4:has-text("Comités y Jurados")', '#btnAddComite'], ancho: '#paso4', pad: 10 }, [
    N(q('input[type=radio][id^="tipoPartComite"]'), 'Comité o Jurado', 'Indica si participaste en un comité de tesis o como jurado de examen.'),
    N(q('select[name="subapartadoComite[]"]'), 'Tipo de comité', 'Tesis o Tutoriales.'),
    N(q('select[name="nivelAcademico[]"]'), 'Nivel académico', 'Licenciatura, Maestría o Doctorado.'),
    N(q('input[name="programaPosgrado[]"]'), 'Programa', 'Programa de posgrado.'),
    N(q('input[name="tituloTesisComite[]"]'), 'Título', 'Título de la tesis o del examen.'),
    N(q('input[name="estudianteComite[]"]'), 'Estudiante', 'Nombre del estudiante.'),
    N(q('button:has-text("Guardar Todo")'), 'Guardar Todo', 'Guarda comités y jurados.'),
  ]);
  await p.selectOption(q('select[name="tipoEstudiante[]"]'), { index: 1 });
  await p.fill(q('input[name="nombreEstudianteParticipacion[]"]'), 'Mariana López Díaz');
  await p.fill(q('input[name="procedenciaServicio[]"]'), 'Universidad Ejemplo del Norte');
  await p.fill(q('input[name="tituloProyectoEstudiante[]"]'), 'Caracterización de películas delgadas');
  C.paso4b = await capturar(p, 'paso4b', { sel: ['#paso4 h4:has-text("Estudiantes")', '#btnAddEstudiante', '#btnSiguiente'], ancho: '#paso4', pad: 10 }, [
    N(q('select[name="tipoEstudiante[]"]'), 'Tipo', 'Proyecto de investigación o Servicio social.'),
    N(q('input[name="nombreEstudianteParticipacion[]"]'), 'Nombre', 'Nombre completo del estudiante.'),
    N(q('input[name="procedenciaServicio[]"]'), 'Procedencia', 'Institución de origen (servicio social).'),
    N(q('input[name="tituloProyectoEstudiante[]"]'), 'Proyecto', 'Título del proyecto en el que participa.'),
    N('#btnAddEstudiante', 'Agregar', 'Añade otro estudiante.'),
    N('#formEstudiantes button[type=submit]', 'Guardar', 'Guarda los estudiantes.'),
  ]);

  // Paso 5: Congresos / Eventos
  await irPaso(p, 5); q = enPaso(5);
  await p.fill(q('input[name="tituloTrabajo[]"]'), 'Adsorción de H2 en silicano dopado');
  await p.fill(q('input[name="autores[]"]'), 'C. Méndez-Ruiz, M. López');
  await p.fill(q('input[name="nombreEvento[]"]'), 'Congreso Nacional de Física');
  await p.fill(q('input[name="lugar[]"]'), 'Mérida, Yucatán');
  await p.fill(q('input[name="fechaInicio[]"]'), '2026-10-06');
  await p.fill(q('input[name="fechaFin[]"]'), '2026-10-10');
  await p.fill(q('input[name="ponente[]"]'), 'C. Méndez-Ruiz');
  await p.selectOption(q('select[name="tipoEvento[]"]'), { index: 5 });
  await p.fill(q('input[name="nombreEventoSimple[]"]'), 'Seminario de Nanomateriales');
  await p.fill(q('input[name="numPonentes[]"]'), '6');
  await p.fill(q('input[name="numAsistentes[]"]'), '85');
  C.paso5 = await capturar(p, 'paso5', { sel: ['#paso5', '#btnSiguiente'], pad: 8 }, [
    N(q('input[name="tituloTrabajo[]"]'), 'Congresos', 'Título del trabajo, autores, evento, lugar, fechas y ponente.'),
    N(q('input[name="fechaInicio[]"]'), 'Fechas', 'Inicio y fin del congreso.'),
    N(q('button:has-text("Guardar Congresos")'), 'Guardar Congresos', 'Guarda los trabajos presentados.'),
    N(q('select[name="tipoEvento[]"]'), 'Eventos organizados', 'Tipo de evento (coloquio, conferencia, curso, seminario…).'),
    N(q('input[name="numPonentes[]"]'), 'Ponentes y asistentes', 'Número de ponentes y de asistentes.'),
    N(q('button:has-text("Guardar Eventos")'), 'Guardar Eventos', 'Guarda los eventos organizados.'),
  ]);

  // Paso 6: Divulgación
  await irPaso(p, 6); q = enPaso(6);
  await p.fill(q('input[name="tituloDivulgacion[]"]'), '¿Cómo funciona un sensor de gas?');
  await p.fill(q('input[name="autoresDivulgacion[]"]'), 'C. Méndez-Ruiz');
  await p.fill(q('input[name="revistaDivulgacion[]"]'), 'Revista Ciencia para Todos');
  C.paso6 = await capturar(p, 'paso6', { sel: ['#paso6', '#btnSiguiente'], pad: 8 }, [
    N(q('select[name="tipoDivulgacion[]"]'), 'Tipo', 'Artículo o libro de divulgación.'),
    N(q('select[name="tipoEventoDivulgacion[]"]'), 'Tipo de evento', 'Si fue un evento dirigido al público.'),
    N(q('input[name="tituloDivulgacion[]"]'), 'Título', 'Título de la actividad.'),
    N(q('input[name="autoresDivulgacion[]"]'), 'Autores y revista', 'Autores y medio donde se publicó.'),
    N(q('select[name="modalidadDivulgacion[]"]'), 'Modalidad', 'Presencial o en línea.'),
    N(q('button:has-text("Guardar Cambios")'), 'Guardar Cambios', 'Guarda la divulgación.'),
  ]);

  // Paso 7 (igual que 10–13)
  await irPaso(p, 7); q = enPaso(7);
  await p.fill(q('textarea[name="descripcion"]'), 'Solicitud MX/a/2026/000123: sensor de gas de bajo consumo.');
  C.paso7 = await capturar(p, 'paso7', { sel: ['#paso7', '#btnSiguiente'], pad: 8 }, [
    N(q('h4'), 'Título del paso', 'Patente (y del mismo modo: Comisiones, Vinculación, Distinciones y Logros).'),
    N(q('textarea[name="descripcion"]'), 'Descripción libre', 'Escribe los detalles. Puedes usar varios renglones.'),
    N(q('button:has-text("Guardar Cambios")'), 'Guardar Cambios', 'Guarda el texto. Si vuelves a guardar, se reemplaza.'),
  ]);

  // Paso 8: Estancias
  await irPaso(p, 8); q = enPaso(8);
  await p.selectOption(q('select[name="tipoEstancia[]"]'), { index: 1 });
  await p.fill(q('input[name="nombreEstancia[]"]'), 'Dr. Hiroshi Tanaka');
  await p.selectOption(q('select[name="origenEstancia[]"]'), { index: 2 });
  await p.fill(q('input[name="institucionProcedencia[]"]'), 'Universidad de Tohoku');
  await p.fill(q('input[name="fechaInicioEstancia[]"]'), '2026-06-01');
  await p.fill(q('input[name="fechaFinEstancia[]"]'), '2026-06-30');
  C.paso8 = await capturar(p, 'paso8', { sel: ['#paso8', '#btnSiguiente'], pad: 8 }, [
    N(q('select[name="tipoEstancia[]"]'), 'Tipo', 'Visita recibida o estancia realizada.'),
    N(q('input[name="nombreEstancia[]"]'), 'Nombre', 'Persona visitante o investigador que hizo la estancia.'),
    N(q('select[name="origenEstancia[]"]'), 'Origen', 'Nacional o extranjero.'),
    N(q('input[name="institucionProcedencia[]"]'), 'Institución', 'Institución de procedencia o destino.'),
    N(q('input[name="fechaInicioEstancia[]"]'), 'Fechas', 'Inicio y fin de la estancia.'),
    N(q('button:has-text("Guardar Cambios")'), 'Guardar Cambios', 'Guarda las estancias.'),
  ]);

  // Paso 9: Financiados (carga lo ya guardado)
  await irPaso(p, 9); q = enPaso(9);
  C.paso9 = await capturar(p, 'paso9', { sel: ['#paso9', '#btnSiguiente'], pad: 8 }, [
    N(q('input[name="tituloFinanciacion[]"]'), 'Título del proyecto', 'Se precarga lo que ya guardaste.'),
    N(q('input[name="fuenteFinanciamiento[]"]'), 'Fuente', 'Quién financia el proyecto.'),
    N(q('select[name="clasificacionFinanciacion[]"]'), 'Clasificación', 'Básico, Aplicado, Desarrollo Tecnológico o Innovación.'),
    N(q('select[name="indoleFinanciacion[]"]'), 'Índole', 'Investigación, infraestructura, vinculación…'),
    N(q('h6:has-text("Participantes")'), 'Participantes', 'Nombre, tipo (académico o estudiante) e institución. El botón «+» agrega otro.'),
    N('#btnAddFinance', 'Agregar Proyecto', 'Añade otro proyecto financiado.'),
    N(q('button:has-text("Guardar Cambios")'), 'Guardar Cambios', 'Guarda los proyectos.'),
  ]);

  // Paso 14: Generar
  await irPaso(p, 14);
  await p.click('#btnGenerarReporte');
  await p.waitForSelector('#reporteStatus .alert', { timeout: 60000 });
  await p.waitForTimeout(400);
  C.paso14 = await capturar(p, 'paso14', { sel: ['#paso14', '#btnSiguiente'], pad: 8 }, [
    N('#paso14 h4', '¡Proceso completado!', 'Llegaste al final de la captura.'),
    N('#btnGenerarReporte', 'Generar Reporte', 'Crea el PDF con todo lo capturado (tarda unos segundos).'),
    N('#reporteStatus a[download]', 'Descargar PDF', 'Guarda el informe en tu computadora.'),
    N('#reporteStatus a[target=_blank]', 'Abrir en nueva pestaña', 'Lo muestra en el navegador para revisarlo.'),
  ]);

  // PDF generado -> imagen
  const url = await p.getAttribute('#reporteStatus a[download]', 'href');
  const pdf = await p.request.get(BASE + url);
  const pdfPath = path.join(TMP, 'informe.pdf');
  fs.writeFileSync(pdfPath, await pdf.body());
  try {
    execFileSync('pdftoppm', ['-r', '110', '-png', '-f', '1', '-l', '1', pdfPath, path.join(TMP, 'informe_p')]);
    const img = fs.readdirSync(TMP).find((f) => f.startsWith('informe_p') && f.endsWith('.png'));
    // Ubica cada parte del informe con las coordenadas reales de sus palabras
    const xml = execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', pdfPath, '-']).toString();
    const palabras = [...xml.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map((m) => ({ x1: +m[1], y1: +m[2], x2: +m[3], y2: +m[4], t: m[5] }));
    const pag = xml.match(/<page width="([\d.]+)" height="([\d.]+)"/);
    const k = 850 / +pag[1];
    const buscar = (t) => palabras.find((w) => w.t === t);
    const entre = (ya, yb) => palabras.filter((w) => w.y1 >= ya - 0.5 && w.y1 <= yb + 0.5);
    const caja = (ws) => {
      const x1 = Math.min(...ws.map((w) => w.x1)), y1 = Math.min(...ws.map((w) => w.y1));
      const x2 = Math.max(...ws.map((w) => w.x2)), y2 = Math.max(...ws.map((w) => w.y2));
      return { x: (x1 - 3) * k, y: (y1 - 3) * k, w: (x2 - x1 + 6) * k, h: (y2 - y1 + 6) * k };
    };
    const titulo = buscar('INFORME'), nombre = buscar('Nombre:'), pride = buscar('PRIDE:');
    const inv = palabras.find((w) => w.t === 'Investigación' && palabras.some((v) => v.t === '1.' && Math.abs(v.y1 - w.y1) < 1));
    const azul = buscar('Fundamentos');
    const docencia = palabras.find((w) => w.t === 'Docencia' && w.y1 > (azul ? azul.y1 : 0));
    const marcas = [];
    if (titulo) marcas.push({ t: 'Título del informe', d: 'Informe anual del año en curso.', ...caja(entre(titulo.y1, titulo.y1)) });
    if (nombre && pride) marcas.push({ t: 'Datos del investigador', d: 'Nombre, categoría, departamento, SNI y PRIDE (de «Información»).', ...caja(entre(nombre.y1, pride.y1)) });
    if (inv) marcas.push({ t: 'Secciones institucionales', d: 'Títulos y subtítulos oficiales del formato del informe.', ...caja(entre(inv.y1, inv.y1)) });
    if (azul && docencia) marcas.push({ t: 'Tus datos (en azul)', d: 'Lo que capturaste en cada paso del Reporte.', ...caja(entre(azul.y1, docencia.y1 - 14)) });
    C.pdf = { tipo: 'pantalla', id: 'pdf', img: path.join(TMP, img), w: 850, h: 850 * (+pag[2] / +pag[1]), marcas };
  } catch (e) {
    console.warn('No se pudo convertir el PDF a imagen (¿falta pdftoppm?):', e.message);
  }

  // ---------- Administrador
  p = await entrar(browser, 'adm');
  C.admPanel = await capturar(p, 'adm_panel', 'viewport', [
    N('a.sidebar-link:has-text("Administración")', 'Administración', 'Solo visible para Administrador y Super Admin.'),
    N('text=Administrador', 'Tu rol', 'Confirma que entraste como Administrador.'),
  ]);
  await ir(p, '/Administracion?table=Cliente');
  C.admClientes = await capturar(p, 'adm_clientes', { sel: ['#crud-admin-screen'], pad: 0, vw: 960 }, [
    N('#crud-admin-screen a.btn-outline-secondary', 'Regresar', 'Vuelve al Panel de Servicios.'),
    N('#selectorTabla a:has-text("Clientes")', 'Clientes', 'Cuentas de acceso (nombre, correo, rol).'),
    N('#selectorTabla a:has-text("Usuarios")', 'Usuarios', 'Vínculo de cada cuenta con su clave de Google Scholar.'),
    N('button.nav-link:has-text("Ver")', 'Ver', 'Lista de registros.'),
    N('button.nav-link:has-text("Añadir")', 'Añadir', 'Crear un registro nuevo.'),
    N('th:has-text("Rol")', 'Columna Rol', '0 = sin acceso · 1 = Investigador · 2 = Administrador · 3 = Super Admin.'),
    N('tr:has-text("Ana Torres")', 'Cuenta pendiente', 'Rol 0: se registró pero aún no puede entrar. La aprueba el Super Admin.'),
  ]);
  await p.click('button.nav-link:has-text("Añadir")'); await p.waitForTimeout(400);
  await p.fill('#add input[name="rol"]', '1');
  await p.fill('#add input[name="name"]', 'Dra. Paula Núñez Soto');
  await p.fill('#add input[name="email"]', 'paula.nunez@ejemplo.edu.mx');
  await p.fill('#add input[name="password"]', 'Temporal2026');
  C.admAnadir = await capturar(p, 'adm_anadir', { sel: ['#crud-admin-screen'], pad: 0, vw: 960 }, [
    N('#add input[name="rol"]', 'Rol', 'Número del rol. Un Administrador solo puede crear roles 0, 1 o 2.'),
    N('#add input[name="name"]', 'Nombre', 'Nombre completo de la persona.'),
    N('#add input[name="email"]', 'Correo', 'Será su usuario para iniciar sesión.'),
    N('#add input[name="password"]', 'Contraseña', 'Contraseña inicial. Compártela de forma segura.'),
    N('#add button[type=submit]', 'Guardar', 'Crea la cuenta.'),
  ]);
  await ir(p, '/Administracion?table=Usuario');
  C.admUsuarios = await capturar(p, 'adm_usuarios', { sel: ['#crud-admin-screen'], pad: 0, vw: 960 }, [
    N('#selectorTabla a:has-text("Usuarios")', 'Tabla Usuarios', 'Estás viendo los vínculos con Google Scholar.'),
    N('#crud-admin-screen table thead', 'Columnas', 'ID de la cuenta, clave de Google Scholar, afiliación y citas.'),
    N('button.nav-link:has-text("Añadir")', 'Añadir', 'Vincula manualmente una cuenta con su clave de Scholar.'),
  ]);
  await p.click('button.nav-link:has-text("Añadir")'); await p.waitForTimeout(400);
  await p.fill('#add input[name="create-id"]', '5');
  await p.fill('#add input[name="key"]', 'PqRsTuVAAAAJ');
  await p.fill('#add input[name="cites"]', '0');
  C.admUsuariosAnadir = await capturar(p, 'adm_usuarios_anadir', { sel: ['#crud-admin-screen'], pad: 0, vw: 960 }, [
    N('#add input[name="create-id"]', 'ID', 'El ID de la cuenta (columna ID de la tabla Clientes).'),
    N('#add input[name="key"]', 'Clave Google Scholar', 'Identificador del perfil (texto después de «user=»).'),
    N('#add input[name="cites"]', 'Citas', 'Número de citas (se puede dejar en 0).'),
    N('#add button[type=submit]', 'Guardar', 'Crea el vínculo. No se permite repetir una clave ya registrada.'),
  ]);

  // ---------- Super Admin
  p = await entrar(browser, 'sup');
  C.supPanel = await capturar(p, 'sup_panel', 'viewport', [
    N('a.sidebar-link:has-text("Administración")', 'Administración', 'Cuentas, roles y vínculos con Google Scholar.'),
    N('label[for="vbtn-radio5"]', 'Configuración', 'Exclusivo del Super Admin: clave de SerpAPI de la institución.'),
    N('text=Super Admin', 'Tu rol', 'Confirma que entraste como Super Admin.'),
  ]);
  await ir(p, '/Panel/Configuracion');
  C.supConfigOk = await capturar(p, 'sup_config_ok', { sel: ['#main-content .card'], pad: 8, vw: 1100 }, [
    N('text=Usando la clave de la institución', 'Clave activa', 'Las consultas a Google Scholar gastan búsquedas de esta cuenta.'),
    N('.font-monospace', 'Clave oculta', 'Solo se muestran los últimos 4 caracteres.'),
    N('text=Actualizada', 'Historial', 'Quién y cuándo la cambió por última vez.'),
    N('button:has-text("Probar clave")', 'Probar clave', 'Comprueba la clave y muestra plan, búsquedas restantes y usadas en el mes (no gasta búsquedas).'),
    N('button:has-text("Eliminar")', 'Eliminar', 'Borra la clave. Mientras no haya otra, no se podrán consultar artículos.'),
    N('#serpapiKey', 'Reemplazar', 'Pega aquí una clave nueva para cambiarla.'),
  ]);
  await p.click('button:has-text("Eliminar")'); await p.waitForLoadState('networkidle'); await p.waitForTimeout(400);
  await ir(p, '/Panel/Configuracion');
  await p.fill('#serpapiKey', 'd3m0' + '0'.repeat(56) + 'A1B2');
  await p.click('#toggleSerpapiKey');
  C.supConfigVacia = await capturar(p, 'sup_config_vacia', { sel: ['#main-content .card'], pad: 8, vw: 1100 }, [
    N('text=No hay ninguna clave configurada', 'Sin clave', 'Estado de una instalación nueva: nadie puede consultar Google Scholar todavía.'),
    N('#serpapiKey', 'Clave de SerpAPI', 'Pega la «API Key» de la cuenta de SerpAPI de la institución.'),
    N('#toggleSerpapiKey', 'Mostrar / ocultar', 'Permite revisar que la pegaste completa.'),
    N('a:has-text("serpapi.com/manage-api-key")', 'Dónde obtenerla', 'En tu cuenta de SerpAPI, sección «API Key».'),
    N('button:has-text("Probar y guardar")', 'Probar y guardar', 'La comprueba con SerpAPI y la guarda cifrada. Si SerpAPI la rechaza, no se guarda.'),
  ]);
  await ir(p, '/Key');
  C.supKey = await capturar(p, 'sup_key', { sel: ['.form-container'], pad: 40 }, [
    N('.alert-warning', 'Aviso de primer arranque', 'Aparece mientras no haya clave de SerpAPI configurada.'),
    N('#btnIrConfiguracion', 'Ir a Configuración', 'Solo lo ve el Super Admin: lleva directo a capturar la clave.'),
    N('#scholarKey', 'Clave de Google Scholar', 'Captúrala después de configurar SerpAPI.'),
  ]);
  await ir(p, '/Panel/Configuracion');
  await p.fill('#serpapiKey', 'd3m0' + '0'.repeat(56) + 'A1B2');
  await p.click('button:has-text("Probar y guardar")'); await p.waitForLoadState('networkidle');

  await ir(p, '/Administracion?table=Cliente');
  C.supClientes = await capturar(p, 'sup_clientes', { sel: ['#crud-admin-screen'], pad: 0, vw: 960 }, [
    N('button.nav-link:has-text("Actualizar")', 'Actualizar', 'Solo Super Admin: cambia el rol de una cuenta (aprobar, ascender o quitar acceso).'),
    N('button.nav-link:has-text("Eliminar")', 'Eliminar', 'Solo Super Admin: borra una cuenta por su ID.'),
    N('tr:has-text("Ana Torres")', 'Solicitud pendiente', 'Rol 0: se registró y espera aprobación. Su ID es 4.'),
  ]);
  await p.click('button.nav-link:has-text("Actualizar")'); await p.waitForTimeout(400);
  await p.fill('#update-id', '4');
  await p.selectOption('#update-rol', '1');
  C.supActualizar = await capturar(p, 'sup_actualizar', { sel: ['#crud-admin-screen'], pad: 0, vw: 960 }, [
    N('#update-id', 'ID de la cuenta', 'El número de la columna ID (Ana Torres = 4).'),
    N('#update-rol', 'Nuevo rol', 'Usuario (1) para aprobar a un investigador; Administrador (2); Super Admin (3); Cliente (0) quita el acceso.'),
    N('#update button[type=submit]', 'Actualizar', 'Aplica el cambio de inmediato.'),
  ]);
  await p.click('button.nav-link:has-text("Eliminar")'); await p.waitForTimeout(400);
  await p.fill('#delete-id', '4');
  C.supEliminar = await capturar(p, 'sup_eliminar', { sel: ['#crud-admin-screen'], pad: 0, vw: 960 }, [
    N('#delete-id', 'ID a eliminar', 'Revisa dos veces el número: la acción no se puede deshacer.'),
    N('#delete button[type=submit]', 'Eliminar', 'Borra la cuenta. No puedes borrar tu propia cuenta.'),
  ]);

  await browser.close();
  return C;
}

// ---------------------------------------------------------------- composición

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');

function paginaPantalla(manual, seccion, titulo, texto, cap) {
  if (!cap) return '';
  const marcas = cap.marcas.map((m, i) =>
    `<div class="marca" data-i="${i}" data-x="${m.x}" data-y="${m.y}" data-w="${m.w}" data-h="${m.h}"><span>${i + 1}</span></div>`).join('');
  const tarjetas = cap.marcas.map((m, i) =>
    `<div class="tarjeta" data-i="${i}"><div class="num">${i + 1}</div><div><b>${esc(m.t)}</b><p>${esc(m.d)}</p></div></div>`).join('');
  return `<section class="hoja pantalla" data-w="${cap.w}" data-h="${cap.h}">
    <header><div class="manual">${esc(manual)}</div><div class="seccion">${esc(seccion)}</div></header>
    <h2>${esc(titulo)}</h2><p class="intro">${texto}</p>
    <div class="fig"><img src="${b64(cap.img)}">${marcas}</div>
    <div class="col">${tarjetas}</div>
    <svg class="flechas"></svg>
    <footer></footer>
  </section>`;
}

function paginaHTML(manual, seccion, titulo, cuerpo) {
  return `<section class="hoja libre">
    <header><div class="manual">${esc(manual)}</div><div class="seccion">${esc(seccion)}</div></header>
    <h2>${esc(titulo)}</h2>${cuerpo}<footer></footer></section>`;
}

function flujo(pasos) {
  return `<div class="flujo">${pasos.map((p, i) =>
    `${i ? '<div class="flecha-h">➜</div>' : ''}<div class="paso"><div class="n">${i + 1}</div><b>${esc(p[0])}</b><p>${esc(p[1])}</p></div>`).join('')}</div>`;
}

function comandos(lista) {
  return `<div class="comandos">${lista.map(([cmd, t, d]) =>
    `<div class="fila"><pre>${esc(cmd)}</pre><div class="flecha-h">➜</div><div class="tarjeta fija"><div><b>${esc(t)}</b><p>${esc(d)}</p></div></div></div>`).join('')}</div>`;
}

function portada(titulo, rol, descripcion, indice) {
  return `<section class="hoja portada">
    <div class="banda"></div>
    <div class="contenido">
      <div class="logo">🎓</div>
      <div class="sub">Plataforma de Servicios Académicos</div>
      <h1>${esc(titulo)}</h1>
      <div class="rol">${esc(rol)}</div>
      <p>${descripcion}</p>
      <div class="indice"><b>Contenido</b><ol>${indice.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>
      <div class="nota">Las capturas usan <b>datos de ejemplo</b> (personas y artículos ficticios).</div>
    </div></section>`;
}

const CSS = `
@page { size: 11in 8.5in; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Inter, "Segoe UI", Roboto, Arial, sans-serif; color: #1a2b42; background: #fff; }
.hoja { position: relative; width: 1056px; height: 816px; overflow: hidden; page-break-after: always; background: #fff; }
header { position: absolute; top: 0; left: 0; right: 0; height: 38px; background: #002855; color: #fff; display: flex; justify-content: space-between; align-items: center; padding: 0 32px; font-size: 12px; }
header .seccion { color: #ffd800; font-weight: 600; }
footer { position: absolute; bottom: 12px; right: 32px; font-size: 11px; color: #6b7685; }
h2 { position: absolute; top: 52px; left: 32px; right: 32px; margin: 0; font-size: 24px; color: #002855; }
.intro { position: absolute; top: 88px; left: 32px; right: 32px; margin: 0; font-size: 13.5px; color: #4a5568; line-height: 1.4; }
.fig { position: absolute; left: 32px; top: 132px; border: 1px solid #d7dde5; border-radius: 6px; box-shadow: 0 4px 16px rgba(0,40,85,.12); }
.fig img { display: block; border-radius: 6px; }
.marca { position: absolute; border: 3px solid #ffb703; border-radius: 6px; background: rgba(255,216,0,.12); }
.marca span { position: absolute; top: calc(50% - 11px); left: -27px; width: 22px; height: 22px; border-radius: 50%; background: #ffb703; color: #002855; font-weight: 800; font-size: 12px; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 2px #fff; }
.col { position: absolute; left: 712px; top: 132px; width: 312px; }
.tarjeta { position: absolute; left: 0; width: 312px; display: flex; gap: 10px; background: #fff; border: 1px solid #d7dde5; border-left: 5px solid #ffb703; border-radius: 8px; padding: 8px 10px; box-shadow: 0 2px 8px rgba(0,40,85,.10); }
.tarjeta .num { flex: 0 0 22px; height: 22px; border-radius: 50%; background: #002855; color: #ffd800; font-weight: 800; font-size: 12px; display: flex; align-items: center; justify-content: center; }
.tarjeta b { font-size: 13px; color: #002855; }
.tarjeta p { margin: 2px 0 0; font-size: 11.5px; line-height: 1.32; color: #3c4a5c; }
.compacta .tarjeta p { font-size: 10.5px; }
.flechas { position: absolute; inset: 0; width: 1056px; height: 816px; pointer-events: none; overflow: visible; }
.portada .banda { position: absolute; inset: 0 0 auto 0; height: 300px; background: linear-gradient(135deg, #002855, #0a4a8f); }
.portada .contenido { position: absolute; top: 70px; left: 80px; right: 80px; }
.portada .logo { font-size: 46px; }
.portada .sub { color: #ffd800; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; font-size: 14px; margin-top: 6px; }
.portada h1 { color: #fff; font-size: 46px; margin: 8px 0 4px; }
.portada .rol { color: #dce6f5; font-size: 18px; }
.portada p { margin-top: 70px; font-size: 15px; line-height: 1.5; max-width: 880px; }
.portada .indice { margin-top: 14px; background: #f4f6f9; border-radius: 10px; padding: 16px 24px; columns: 2; column-gap: 40px; font-size: 13.5px; }
.portada .indice ol { margin: 6px 0 0; padding-left: 20px; }
.portada .nota { margin-top: 16px; font-size: 12px; color: #6b7685; }
.libre .cuerpo { position: absolute; top: 96px; left: 32px; right: 32px; }
.flujo { display: flex; align-items: stretch; gap: 8px; margin: 18px 0; }
.flujo .paso { flex: 1; background: #fff; border: 1px solid #d7dde5; border-top: 5px solid #ffb703; border-radius: 10px; padding: 12px; box-shadow: 0 2px 8px rgba(0,40,85,.08); }
.flujo .paso .n { width: 26px; height: 26px; border-radius: 50%; background: #002855; color: #ffd800; font-weight: 800; display: flex; align-items: center; justify-content: center; margin-bottom: 6px; }
.flujo .paso b { color: #002855; font-size: 14px; }
.flujo .paso p { margin: 4px 0 0; font-size: 12px; line-height: 1.35; color: #3c4a5c; }
.flecha-h { display: flex; align-items: center; color: #002855; font-size: 26px; font-weight: 800; }
.comandos .fila { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.comandos pre { flex: 0 0 470px; margin: 0; background: #0f1b2d; color: #d7f5c9; padding: 12px 14px; border-radius: 8px; font-size: 12.5px; white-space: pre-wrap; }
.comandos .tarjeta.fija { position: static; flex: 1; }
table.roles { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
table.roles th { background: #002855; color: #fff; text-align: left; padding: 8px; }
table.roles td { border-bottom: 1px solid #e1e6ee; padding: 8px; vertical-align: top; }
.aviso { background: #fff8db; border-left: 5px solid #ffb703; padding: 10px 14px; border-radius: 6px; font-size: 13px; margin-top: 12px; }
`;

// Coloca tarjetas junto a su elemento y dibuja las flechas (se ejecuta en el navegador).
const LAYOUT = `
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  document.querySelectorAll('.hoja.pantalla').forEach((hoja) => {
    const W = +hoja.dataset.w, H = +hoja.dataset.h;
    const s = Math.min(660 / W, 640 / H);
    const fig = hoja.querySelector('.fig'), img = fig.querySelector('img');
    img.style.width = (W * s) + 'px'; img.style.height = (H * s) + 'px';
    const figTop = 132, figLeft = 32;
    const marcas = [...fig.querySelectorAll('.marca')];
    marcas.forEach((m) => {
      m.style.left = (m.dataset.x * s - 3) + 'px'; m.style.top = (m.dataset.y * s - 3) + 'px';
      m.style.width = (m.dataset.w * s + 6) + 'px'; m.style.height = (m.dataset.h * s + 6) + 'px';
    });
    const col = hoja.querySelector('.col');
    const tarjetas = [...col.querySelectorAll('.tarjeta')];
    const objetivo = tarjetas.map((t, i) => { const m = marcas[i]; return figTop + (+m.dataset.y + m.dataset.h / 2) * s; });
    const banda = (i) => Math.round(objetivo[i] / 28);
    const xder = (i) => +marcas[i].dataset.x + +marcas[i].dataset.w;
    const orden = tarjetas.map((_, i) => i).sort((a, b) => (banda(a) - banda(b)) || (xder(b) - xder(a)));
    orden.forEach((i, k) => {
      tarjetas[i].querySelector('.num').textContent = k + 1;
      marcas[i].querySelector('span').textContent = k + 1;
    });
    const colocar = () => {
      const GAP = 8, TOP = 132, BOTTOM = 790;
      const hs = tarjetas.map((t) => t.offsetHeight);
      const y = [];
      let prev = TOP - GAP;
      orden.forEach((i) => { y[i] = Math.max(objetivo[i] - hs[i] / 2, prev + GAP); prev = y[i] + hs[i]; });
      let next = BOTTOM + GAP;
      [...orden].reverse().forEach((i) => { y[i] = Math.min(y[i], next - GAP - hs[i]); next = y[i]; });
      return { y, ok: Math.min(...y) >= TOP - 1, hs };
    };
    let r = colocar();
    if (!r.ok) { hoja.classList.add('compacta'); r = colocar(); }
    tarjetas.forEach((t, i) => { t.style.top = (r.y[i] - 132) + 'px'; });
    const svg = hoja.querySelector('svg.flechas');
    svg.innerHTML = '<defs><marker id="p' + Math.random().toString(36).slice(2) + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#002855"/></marker></defs>';
    const mid = svg.querySelector('marker').id;
    tarjetas.forEach((t, i) => {
      const m = marcas[i];
      const sx = 712 - 2, sy = r.y[i] + r.hs[i] / 2;
      const bx1 = figLeft + m.dataset.x * s, bx2 = bx1 + m.dataset.w * s;
      const by1 = figTop + m.dataset.y * s, by2 = by1 + m.dataset.h * s;
      const ex = bx2 + 4, ey = Math.min(Math.max(sy, by1 + 4), by2 - 4);
      const d = 'M' + sx + ',' + sy + ' C' + (sx - 50) + ',' + sy + ' ' + (ex + 50) + ',' + ey + ' ' + ex + ',' + ey;
      for (const [w, c] of [[6, 'rgba(255,255,255,.9)'], [2.2, '#002855']]) {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', c); p.setAttribute('stroke-width', w);
        if (c === '#002855') p.setAttribute('marker-end', 'url(#' + mid + ')');
        svg.appendChild(p);
      }
    });
  });
  const hojas = [...document.querySelectorAll('.hoja')];
  hojas.forEach((h, i) => { const f = h.querySelector('footer'); if (f) f.textContent = 'Página ' + (i + 1) + ' de ' + hojas.length; });
})();
`;

// ---------------------------------------------------------------- manuales

function manualInvestigador(C) {
  const M = 'Manual del Investigador';
  const secciones = ['Antes de empezar', 'Registro e inicio de sesión', 'Clave de Google Scholar', 'Panel de servicios',
    'Adquisición de artículos', 'Información académica', 'Reporte en 14 pasos', 'Informe Anual y PDF'];
  return [
    portada(M, 'Para investigadores y académicos (rol: Usuario)',
      'Este manual explica, pantalla por pantalla, cómo crear tu cuenta, entrar, vincular tu perfil de Google Scholar, elegir tus artículos, capturar la información del informe anual y descargarlo en PDF. Cada número en las capturas corresponde a una tarjeta con su explicación.', secciones),
    paginaHTML(M, 'Antes de empezar', 'Tu recorrido en la plataforma', `<div class="cuerpo">
      ${flujo([['Regístrate', 'Crea tu cuenta con nombre, correo y contraseña.'], ['Espera la aprobación', 'El Super Admin activa tu cuenta.'],
        ['Inicia sesión', 'Con tu correo y contraseña.'], ['Vincula Scholar', 'Captura tu clave de Google Scholar (una sola vez).'],
        ['Elige artículos', 'Selecciona y marca tus 3 relevantes.'], ['Captura el reporte', 'Llena los 14 pasos.'], ['Descarga el PDF', 'Genera tu informe anual.']])}
      <table class="roles"><tr><th>Necesitas</th><th>Para qué</th></tr>
        <tr><td>Correo y contraseña</td><td>Entrar a la plataforma. Tu correo es tu usuario.</td></tr>
        <tr><td>Clave de Google Scholar</td><td>El identificador de tu perfil público (texto después de <b>user=</b> en la dirección de tu perfil). Ejemplo: <code>scholar.google.com/citations?user=<b>AbCdEfGAAAAJ</b></code></td></tr>
        <tr><td>Tus datos del periodo</td><td>Libros, tesis, cursos, comités, congresos, divulgación, estancias, proyectos, patentes y logros.</td></tr></table>
      <div class="aviso"><b>Importante:</b> en cada paso del Reporte pulsa <b>Guardar</b> antes de avanzar. El botón «Siguiente» no guarda.</div></div>`),
    paginaPantalla(M, 'Registro e inicio de sesión', 'Crear una cuenta', 'Abre la dirección de la plataforma en tu navegador. Si no tienes cuenta, usa la pestaña «Registrarse».', C.registro),
    paginaPantalla(M, 'Registro e inicio de sesión', 'Cuenta en espera de aprobación', 'Después de registrarte, tu cuenta queda pendiente. Si intentas entrar antes de que la aprueben, verás este aviso.', C.pendiente),
    paginaPantalla(M, 'Registro e inicio de sesión', 'Iniciar sesión', 'Cuando tu cuenta esté aprobada, entra con tu correo y contraseña.', C.login),
    paginaPantalla(M, 'Clave de Google Scholar', 'Vincular tu perfil de Google Scholar', 'La primera vez que entras, la plataforma te pide la clave de tu perfil de Google Scholar para descargar tus artículos.', C.clave),
    paginaPantalla(M, 'Panel de servicios', 'Panel de servicios', 'Es la pantalla principal. Desde el menú de la izquierda llegas a cada servicio.', C.panel),
    paginaPantalla(M, 'Adquisición de artículos', 'Buscar y seleccionar artículos', 'Aquí aparecen todos tus artículos de Google Scholar, del más reciente al más antiguo.', C.adqBusqueda),
    paginaPantalla(M, 'Adquisición de artículos', 'Adquirir y marcar relevantes', 'Al final de la lista están los botones para trabajar con los artículos que marcaste.', C.adqAcciones),
    paginaPantalla(M, 'Adquisición de artículos', 'Guardar tus 3 artículos más relevantes', 'Marca exactamente 3 artículos y pulsa «Relevantes». Se pide confirmación.', C.modalRelevantes),
    paginaPantalla(M, 'Adquisición de artículos', 'Actualizar desde Google Scholar', 'Si publicaste artículos nuevos, el botón «Actualizar» vuelve a descargar tu lista.', C.modalActualizar),
    paginaPantalla(M, 'Información académica', 'Información académica (1 de 2)', 'Datos que encabezan tu informe. Se llenan una vez y se actualizan cuando cambien.', C.info1),
    paginaPantalla(M, 'Información académica', 'Información académica (2 de 2)', 'Selecciona tu departamento y tu categoría, y guarda.', C.info2),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Estructura del Reporte', 'Arriba ves tus datos; debajo, la barra con los 14 pasos de captura.', C.reporte),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 1 · Libros', 'Libros científicos y capítulos de libro publicados en el periodo.', C.paso1),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 2 · Tesis', 'Dirección de tesis concluidas y en proceso.', C.paso2),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 3 · Cursos', 'Cursos impartidos en el periodo.', C.paso3),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 4 · Comités y jurados', 'Participación en comités de tesis o tutoriales y como jurado de exámenes de grado.', C.paso4a),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 4 · Estudiantes', 'Estudiantes en tus proyectos de investigación o de servicio social (en la misma pantalla del paso 4, más abajo).', C.paso4b),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 5 · Difusión', 'Trabajos presentados en congresos (izquierda) y eventos que organizaste (derecha). Cada lado se guarda por separado.', C.paso5),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 6 · Divulgación', 'Actividades de divulgación dirigidas al público general.', C.paso6),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Pasos 7, 10, 11, 12 y 13 · Descripciones', 'Patente (7), Comisiones (10), Vinculación (11), Distinciones (12) y Logros (13) funcionan igual: un cuadro de texto libre.', C.paso7),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 8 · Estancias', 'Visitantes recibidos y estancias académicas realizadas.', C.paso8),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 9 · Proyectos financiados', 'Proyectos con financiamiento y sus participantes. Este paso muestra lo que ya guardaste.', C.paso9),
    paginaPantalla(M, 'Reporte en 14 pasos', 'Paso 14 · Generar el informe', 'Cuando termines de capturar, genera el PDF.', C.paso14),
    paginaPantalla(M, 'Informe Anual y PDF', 'Informe Anual (revisión)', 'Muestra todo lo que capturaste, organizado como en el informe. Úsalo para revisar antes de generar el PDF.', C.informe),
    paginaPantalla(M, 'Informe Anual y PDF', 'Una sección abierta', 'Al abrir una sección ves el detalle de lo que capturaste.', C.informeAbierto),
    paginaPantalla(M, 'Informe Anual y PDF', 'El PDF del informe', 'Así se ve la primera página del informe generado. Solo tú puedes descargar tu informe.', C.pdf),
  ];
}

function manualAdministrador(C) {
  const M = 'Manual del Administrador';
  const secciones = ['Qué puede hacer un Administrador', 'Entrar a Administración', 'Tabla Clientes (cuentas)',
    'Crear una cuenta', 'Tabla Usuarios (Google Scholar)', 'Vincular una clave de Scholar', 'Reglas de seguridad'];
  return [
    portada(M, 'Para el personal administrativo (rol: Administrador)',
      'El Administrador tiene todo lo del Investigador (ver su manual) y además la sección <b>Administración</b>, donde consulta las cuentas, crea cuentas nuevas y vincula cuentas con su perfil de Google Scholar.', secciones),
    paginaHTML(M, 'Qué puede hacer un Administrador', 'Roles de la plataforma', `<div class="cuerpo">
      <table class="roles"><tr><th>Rol</th><th>Número</th><th>Puede…</th></tr>
        <tr><td>Sin acceso (Cliente)</td><td>0</td><td>Nada: se registró pero espera aprobación.</td></tr>
        <tr><td>Investigador (Usuario)</td><td>1</td><td>Adquisición, Información, Informe Anual y Reporte.</td></tr>
        <tr><td><b>Administrador</b></td><td><b>2</b></td><td>Todo lo anterior + <b>Administración</b>: ver cuentas, crear cuentas (rol 0 a 2) y vincular claves de Scholar.</td></tr>
        <tr><td>Super Admin</td><td>3</td><td>Todo lo anterior + cambiar roles, eliminar cuentas y <b>Configuración</b> (clave de SerpAPI).</td></tr></table>
      ${flujo([['Entra a Administración', 'Desde el menú lateral.'], ['Elige la tabla', 'Clientes (cuentas) o Usuarios (Scholar).'], ['Ver', 'Consulta los registros.'], ['Añadir', 'Crea una cuenta o un vínculo.']])}
      <div class="aviso">Aprobar solicitudes nuevas, cambiar roles y eliminar cuentas lo hace el <b>Super Admin</b>.</div></div>`),
    paginaPantalla(M, 'Entrar a Administración', 'El menú del Administrador', 'Además de los servicios del investigador, tu menú muestra «Administración».', C.admPanel),
    paginaPantalla(M, 'Tabla Clientes (cuentas)', 'Ver las cuentas', 'La tabla Clientes lista todas las cuentas con su rol.', C.admClientes),
    paginaPantalla(M, 'Crear una cuenta', 'Añadir una cuenta', 'En la pestaña «Añadir» creas una cuenta con su rol inicial.', C.admAnadir),
    paginaPantalla(M, 'Tabla Usuarios (Google Scholar)', 'Ver los vínculos con Google Scholar', 'Cada fila une una cuenta (por su ID) con la clave de su perfil de Google Scholar.', C.admUsuarios),
    paginaPantalla(M, 'Vincular una clave de Scholar', 'Vincular una cuenta con Google Scholar', 'Útil si una persona no puede capturar su clave por sí misma.', C.admUsuariosAnadir),
    paginaHTML(M, 'Reglas de seguridad', 'Reglas que aplica el sistema', `<div class="cuerpo">
      ${flujo([['Solo roles 2 y 3', 'Administración rechaza a cualquier otro rol, aunque conozca la dirección.'],
        ['Sin roles mayores', 'Un Administrador no puede crear cuentas de rol mayor al suyo.'],
        ['Rol al instante', 'Si te quitan el rol, pierdes el acceso de inmediato.'],
        ['Sesión segura', 'Usa «Salir» al terminar, sobre todo en equipos compartidos.']])}
      <div class="aviso">Cada persona solo puede ver y modificar <b>sus propios</b> datos del reporte y descargar <b>su propio</b> informe.</div></div>`),
  ];
}

function manualSuperAdmin(C) {
  const M = 'Manual del Super Admin';
  const secciones = ['Instalación con Docker', 'Crear el primer Super Admin', 'Primer inicio de sesión',
    'Configuración: clave de SerpAPI', 'Aprobar cuentas y cambiar roles', 'Eliminar cuentas', 'Respaldos y mantenimiento'];
  return [
    portada(M, 'Para quien administra la plataforma (rol: Super Admin)',
      'El Super Admin instala la plataforma, configura la <b>clave de SerpAPI de la institución</b> (con la que se consultan los artículos de Google Scholar), aprueba las cuentas nuevas y asigna roles. También tiene todo lo del Investigador y del Administrador (ver sus manuales).', secciones),
    paginaHTML(M, 'Instalación con Docker', 'Instalar y arrancar', `<div class="cuerpo">${comandos([
      ['git clone https://github.com/ChristopherArgenis/\\\n  Plataforma-Servicios-academicos.git\ncd Plataforma-Servicios-academicos', 'Descargar el proyecto', 'Requiere Git. También puedes descargarlo como ZIP desde GitHub.'],
      ['docker compose up -d --build', 'Construir y arrancar', 'La primera vez tarda unos minutos. Después abre http://localhost:3000 (o la IP del servidor).'],
      ['docker compose exec app python crear_superadmin.py', 'Crear el primer Super Admin', 'Pide nombre, correo y contraseña. Si el correo ya existe, convierte esa cuenta en Super Admin.'],
      ['docker compose ps\ndocker compose logs -f', 'Revisar que funciona', 'Debe aparecer «Up (healthy)». Los logs muestran cada petición.'],
    ])}<div class="aviso">Guía completa (puertos, HTTPS, servidor sin internet, problemas frecuentes): archivo <b>DOCKER.md</b> del proyecto.</div></div>`),
    paginaHTML(M, 'Primer inicio de sesión', 'Orden del primer arranque', `<div class="cuerpo">
      ${flujo([['Crea el Super Admin', 'Con crear_superadmin.py.'], ['Inicia sesión', 'Con ese correo y contraseña.'],
        ['Ir a Configuración', 'Botón que aparece en la pantalla de clave de Scholar.'], ['Clave de SerpAPI', 'Pega la API Key de la institución y guárdala.'],
        ['Clave de Scholar', 'Captura tu clave de Google Scholar.'], ['Aprueba cuentas', 'Asigna rol 1 a los investigadores registrados.']])}
      <div class="aviso">Mientras no haya clave de SerpAPI, <b>nadie</b> puede vincular su perfil ni consultar artículos: la plataforma muestra un aviso en lugar de fallar.</div></div>`),
    paginaPantalla(M, 'Primer inicio de sesión', 'Pantalla de clave de Scholar (sin SerpAPI)', 'En una instalación nueva verás este aviso. Usa el botón para ir a Configuración.', C.supKey),
    paginaPantalla(M, 'Configuración: clave de SerpAPI', 'Menú del Super Admin', 'Tu menú incluye «Administración» y «Configuración».', C.supPanel),
    paginaPantalla(M, 'Configuración: clave de SerpAPI', 'Capturar la clave de SerpAPI', 'Sin clave configurada, la página lo indica en rojo. Pega la API Key de la cuenta de SerpAPI de la institución.', C.supConfigVacia),
    paginaPantalla(M, 'Configuración: clave de SerpAPI', 'Clave guardada', 'La clave queda cifrada en la base de datos. Todas las consultas usan esta cuenta.', C.supConfigOk),
    paginaPantalla(M, 'Aprobar cuentas y cambiar roles', 'Pestañas exclusivas del Super Admin', 'En Administración › Clientes tienes, además, «Actualizar» y «Eliminar».', C.supClientes),
    paginaPantalla(M, 'Aprobar cuentas y cambiar roles', 'Aprobar una cuenta / cambiar su rol', 'Para aprobar a un investigador registrado, cambia su rol de 0 a 1 (Usuario).', C.supActualizar),
    paginaPantalla(M, 'Eliminar cuentas', 'Eliminar una cuenta', 'Úsalo con cuidado: no se puede deshacer.', C.supEliminar),
    paginaHTML(M, 'Respaldos y mantenimiento', 'Respaldos y actualizaciones', `<div class="cuerpo">${comandos([
      ['docker compose cp app:/app/data/data.db ./respaldo-data.db\ndocker compose cp app:/app/data/secret_key ./respaldo-secret_key', 'Respaldar', 'Guarda ambos archivos juntos. Sin secret_key, la clave de SerpAPI guardada deja de poder leerse.'],
      ['git pull\ndocker compose up -d --build', 'Actualizar la plataforma', 'Descarga la versión nueva y reconstruye. Los datos del volumen no se tocan.'],
      ['docker compose restart', 'Reiniciar', 'Las sesiones y los datos se conservan.'],
      ['docker compose down -v', '⚠ Borrar TODO', 'Elimina el volumen con la base de datos. Úsalo solo si quieres empezar de cero.'],
    ])}</div>`),
  ];
}

async function exportar(browser, nombre, hojas) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(nombre)}</title><style>${CSS}</style></head>
    <body>${hojas.join('\n')}<script>${LAYOUT}</script></body></html>`;
  const htmlPath = path.join(TMP, nombre + '.html');
  fs.writeFileSync(htmlPath, html);
  const page = await browser.newPage({ viewport: { width: 1056, height: 816 } });
  await page.goto('file://' + htmlPath);
  await page.waitForTimeout(500);
  const pdf = path.join(SALIDA, nombre + '.pdf');
  await page.pdf({ path: pdf, width: '11in', height: '8.5in', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  await page.close();
  console.log('✔', path.relative(process.cwd(), pdf));
}

(async () => {
  const C = await tomarCapturas();
  const browser = await chromium.launch();
  await exportar(browser, 'Manual_Investigador', manualInvestigador(C));
  await exportar(browser, 'Manual_Administrador', manualAdministrador(C));
  await exportar(browser, 'Manual_SuperAdmin', manualSuperAdmin(C));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
