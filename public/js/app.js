// Dashboard del usuario: resumen semanal, gráficos y CRUD de gastos.

import {
  api, $, $$, el, pesos, usd, numero, fechaCorta, fechaDiaMes, diaSemana, hoyAR, sumarDias,
  iniciales, toast, confirmar, cerrarAlClickFuera, sombraAlScrollear, salir,
} from './common.js';

// ---------- Estado de la página ----------
const estado = {
  usuario: null,
  categorias: [],
  semana: hoyAR(), // cualquier día de la semana que se muestra
  resumen: null,
  editandoId: null, // null = alta, número = edición
};

const MENSAJES_SCORE = {
  Excelente: '¡Muy bien! Usaste poco de tu presupuesto. Las hormigas están bajo control.',
  Bien: 'Vas bien. Ojo con los gastos chicos que se repiten.',
  Atención: 'Estás cerca (o pasado) del presupuesto. Revisá en qué se te va.',
  Crítico: 'Te pasaste bastante del presupuesto. ¡Hora de recortar hormigas!',
};

const claseNivel = (nivel) =>
  'nivel-' + nivel.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** $ 3,2k para las etiquetas de las barras */
const compacto = (n) => (n >= 1000 ? `$${(n / 1000).toFixed(1).replace('.', ',').replace(',0', '')}k` : `$${Math.round(n)}`);

// =========================================================
// RESUMEN SEMANAL
// =========================================================

async function cargarResumen() {
  const r = await api('GET', `/api/resumen?semana=${estado.semana}`);
  estado.resumen = r;
  for (const nodo of $$('.cargando')) nodo.classList.remove('cargando');

  // Hero
  $('#titulo-semana').textContent = r.semana.esActual ? 'Gastaste esta semana' : 'Gastaste esa semana';
  $('#hero-total').textContent = pesos(r.total);
  $('#hero-usd').textContent = r.usd
    ? `≈ ${usd(r.usd.total)} al dólar oficial de hoy (${pesos(r.usd.cotizacion)})`
    : 'Cotización del dólar no disponible por el momento.';

  // Navegación de semanas
  $('#semana-rango').textContent = `${fechaDiaMes(r.semana.inicio)} – ${fechaDiaMes(r.semana.fin)}`;
  $('#semana-siguiente').disabled = r.semana.esActual;
  $('#semana-hoy').hidden = r.semana.esActual;

  renderKpis(r);
  renderScore(r);
  renderBarras(r);
  renderDona(r);
}

function renderKpis(r) {
  $('#kpi-total').textContent = pesos(r.total);
  $('#kpi-cantidad').textContent = `${r.cantidad} ${r.cantidad === 1 ? 'gasto' : 'gastos'}`;

  // Presupuesto + barra de progreso
  $('#kpi-presupuesto').textContent = pesos(r.presupuesto);
  const pct = r.porcentajeUsado;
  const barra = $('#kpi-progreso');
  barra.querySelector('span').style.width = `${Math.min(pct, 100)}%`;
  barra.classList.toggle('alerta', pct >= 80 && pct <= 100);
  barra.classList.toggle('excedido', pct > 100);
  barra.setAttribute('aria-valuenow', String(Math.min(pct, 100)));
  $('#kpi-usado').textContent = pct > 100
    ? `Te pasaste ${pesos(-r.restante)}`
    : `Usaste ${pct} % · quedan ${pesos(r.restante)}`;

  // Dólar
  if (r.usd) {
    $('#kpi-usd').textContent = usd(r.usd.total);
    $('#kpi-cotizacion').textContent = `Oficial venta: ${pesos(r.usd.cotizacion)}`;
  } else {
    $('#kpi-usd').textContent = '—';
    $('#kpi-cotizacion').textContent = 'Cotización no disponible';
  }

  // Variación contra la semana anterior (subir el gasto es malo → rojo)
  const v = r.anterior.variacion;
  const kv = $('#kpi-variacion');
  kv.classList.remove('sube', 'baja');
  if (v === null) {
    kv.textContent = '—';
    $('#kpi-anterior').textContent = 'Sin gastos la semana anterior';
  } else {
    kv.textContent = `${v > 0 ? '▲ +' : v < 0 ? '▼ ' : ''}${v} %`;
    if (v > 0) kv.classList.add('sube');
    if (v < 0) kv.classList.add('baja');
    $('#kpi-anterior').textContent = `Semana anterior: ${pesos(r.anterior.total)}`;
  }
}

function renderScore(r) {
  const anillo = $('#anillo');
  const clase = claseNivel(r.nivel);
  anillo.className = `anillo ${clase}`;
  anillo.style.setProperty('--p', r.score);
  anillo.setAttribute('aria-label', `Score de ahorro: ${r.score} de 100, nivel ${r.nivel}`);
  $('#score-valor').textContent = r.score;
  const badge = $('#score-nivel');
  badge.className = `badge ${clase}`;
  badge.textContent = r.nivel;
  $('#score-mensaje').textContent = r.cantidad === 0
    ? 'Todavía no registraste gastos en esta semana.'
    : MENSAJES_SCORE[r.nivel];
}

function renderBarras(r) {
  const limiteDiario = r.presupuesto / 7;
  const maximo = Math.max(...r.porDia.map((d) => d.total), limiteDiario) * 1.12;
  const hoy = hoyAR();

  const barras = r.porDia.map((d) => {
    const alto = (d.total / maximo) * 100;
    const clases = ['barra'];
    if (d.fecha === hoy) clases.push('hoy');
    if (d.total === 0) clases.push('vacia');
    else if (d.total > limiteDiario) clases.push('sobre');
    return el('li', {
      class: clases.join(' '),
      'aria-label': `${diaSemana(d.fecha)} ${fechaDiaMes(d.fecha)}: ${pesos(d.total)}`,
      title: `${diaSemana(d.fecha)} ${fechaDiaMes(d.fecha)} · ${pesos(d.total)} · ${d.cantidad} gasto(s)`,
    },
    el('span', { class: 'barra-valor', 'aria-hidden': 'true' }, d.total ? compacto(d.total) : ''),
    el('span', { class: 'barra-columna', style: { height: `${alto}%` } }),
    );
  });

  // Línea punteada: límite diario (presupuesto / 7)
  const linea = el('li', {
    class: 'linea-limite', 'aria-hidden': 'true',
    // mismo alto de referencia que las barras: la caja menos el padding superior
    style: { bottom: `calc((100% - 1.4rem) * ${(limiteDiario / maximo).toFixed(4)})` },
  });

  $('#barras-limite').textContent = `Límite diario ${pesos(Math.round(limiteDiario))}`;
  $('#barras').replaceChildren(...barras, linea);
  $('#barras-dias').replaceChildren(
    ...r.porDia.map((d) => el('span', { class: d.fecha === hoy ? 'hoy' : '' }, diaSemana(d.fecha))),
  );
}

function renderDona(r) {
  const dona = $('#dona');
  const leyenda = $('#leyenda');
  $('#dona-cantidad').textContent = r.porCategoria.length;

  if (r.total === 0) {
    dona.style.background = '';
    leyenda.replaceChildren(el('li', { class: 'vacio' }, 'Sin gastos esta semana.'));
    return;
  }

  // conic-gradient: cada categoría ocupa su porcentaje del círculo
  let acumulado = 0;
  const tramos = r.porCategoria.map((c) => {
    const desde = acumulado;
    acumulado += (c.total / r.total) * 100;
    return `${c.color} ${desde}% ${acumulado}%`;
  });
  dona.style.background = `conic-gradient(${tramos.join(', ')})`;
  dona.setAttribute('aria-label', 'Distribución por categoría: ' +
    r.porCategoria.map((c) => `${c.nombre} ${Math.round((c.total / r.total) * 100)} %`).join(', '));

  leyenda.replaceChildren(...r.porCategoria.map((c) =>
    el('li', { title: pesos(c.total) },
      el('span', { class: 'punto', style: { background: c.color } }),
      el('span', { class: 'nombre' }, `${c.icono} ${c.nombre}`),
      el('span', { class: 'pct' }, `${Math.round((c.total / r.total) * 100)} %`),
    ),
  ));
}

// Navegación entre semanas
$('#semana-anterior').addEventListener('click', () => cambiarSemana(-7));
$('#semana-siguiente').addEventListener('click', () => cambiarSemana(7));
$('#semana-hoy').addEventListener('click', () => {
  estado.semana = hoyAR();
  cargarResumen().catch(mostrarError);
});

function cambiarSemana(dias) {
  estado.semana = sumarDias(estado.resumen?.semana.inicio ?? estado.semana, dias);
  cargarResumen().catch(mostrarError);
}

// =========================================================
// LISTADO DE GASTOS (búsqueda en vivo y filtros)
// =========================================================

const filtros = $('#filtros');
let temporizador = null;

function leerFiltros() {
  const datos = new FormData(filtros);
  const params = new URLSearchParams();
  for (const [clave, valor] of datos) if (String(valor).trim()) params.set(clave, String(valor).trim());
  return params;
}

async function cargarGastos() {
  const params = leerFiltros();
  const { gastos } = await api('GET', `/api/gastos?${params}`);
  renderGastos(gastos, params.size > 0);
}

const POR_PAGINA = 15;
let listaGastos = [];
let visibles = POR_PAGINA;

function renderGastos(gastos, filtrado) {
  listaGastos = gastos;
  visibles = POR_PAGINA; // cada búsqueda nueva vuelve a mostrar las primeras 15 filas
  renderFilas();

  const total = gastos.reduce((acc, g) => acc + g.monto, 0);
  $('#resumen-filtro').textContent = gastos.length
    ? `${numero(gastos.length)} ${gastos.length === 1 ? 'gasto' : 'gastos'} · total ${pesos(total)}${filtrado ? ' (filtrado)' : ''}`
    : '';
}

function renderFilas() {
  const mostrar = listaGastos.slice(0, visibles);
  $('#cuerpo-gastos').replaceChildren(...mostrar.map(filaGasto));
  $('#gastos-vacio').hidden = listaGastos.length > 0;
  $('#tabla-gastos').hidden = listaGastos.length === 0;
  const restantes = listaGastos.length - mostrar.length;
  $('#ver-mas').hidden = restantes <= 0;
  $('#btn-ver-mas').textContent = `Ver más (${restantes} restantes)`;
}

$('#btn-ver-mas').addEventListener('click', () => {
  visibles += POR_PAGINA;
  renderFilas();
});

function filaGasto(g) {
  const etiqueta = g.descripcion || g.categoria;
  return el('tr', {},
    el('td', { 'data-col': 'fecha' }, el('time', { datetime: g.fecha }, `${diaSemana(g.fecha)} ${fechaCorta(g.fecha)}`)),
    el('td', { 'data-col': 'categoria' },
      el('span', { class: 'chip-cat' },
        el('span', { class: 'emoji', style: { '--cat': g.color }, 'aria-hidden': 'true' }, g.icono),
        g.categoria,
      ),
    ),
    el('td', { 'data-col': 'descripcion' },
      g.descripcion || el('span', { class: 'sin-desc' }, 'Sin descripción'),
    ),
    el('td', { 'data-col': 'monto', class: 'num' }, pesos(g.monto)),
    el('td', { 'data-col': 'acciones', class: 'acciones' },
      el('button', {
        class: 'icono-btn', type: 'button', title: 'Editar', 'aria-label': `Editar ${etiqueta}`,
        onclick: () => abrirModalGasto(g),
      }, '✏️'),
      el('button', {
        class: 'icono-btn peligro', type: 'button', title: 'Eliminar', 'aria-label': `Eliminar ${etiqueta}`,
        onclick: () => eliminarGasto(g),
      }, '🗑️'),
    ),
  );
}

// Búsqueda en vivo: evento "input" con una pequeña espera (debounce) para no llamar en cada tecla
$('#filtro-q').addEventListener('input', () => {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => cargarGastos().catch(mostrarError), 250);
});
for (const id of ['#filtro-categoria', '#filtro-desde', '#filtro-hasta']) {
  $(id).addEventListener('change', () => cargarGastos().catch(mostrarError));
}
filtros.addEventListener('submit', (e) => e.preventDefault());
filtros.addEventListener('reset', () => setTimeout(() => cargarGastos().catch(mostrarError)));

// =========================================================
// MODAL ALTA / EDICIÓN
// =========================================================

const modalGasto = $('#modal-gasto');
const formGasto = $('#form-gasto');

function renderChipsCategorias() {
  const fieldset = $('#gasto-categorias');
  const legend = fieldset.querySelector('legend');
  fieldset.replaceChildren(legend, ...estado.categorias.map((c) =>
    el('label', {},
      el('input', { type: 'radio', name: 'categoria_id', value: c.id, required: true }),
      el('span', {}, el('span', { 'aria-hidden': 'true' }, c.icono), c.nombre),
    ),
  ));
  // Filtro de categorías
  $('#filtro-categoria').replaceChildren(
    el('option', { value: '' }, 'Todas'),
    ...estado.categorias.map((c) => el('option', { value: c.id }, `${c.icono} ${c.nombre}`)),
  );
}

function abrirModalGasto(gasto = null) {
  estado.editandoId = gasto?.id ?? null;
  formGasto.reset();
  mostrarErrorForm($('#gasto-error'), '');
  $('#modal-gasto-titulo').textContent = gasto ? 'Editar gasto' : 'Nuevo gasto';
  $('#gasto-guardar').textContent = gasto ? 'Guardar cambios' : 'Agregar gasto';

  const fecha = $('#gasto-fecha');
  fecha.max = hoyAR();
  fecha.value = gasto?.fecha ?? hoyAR();
  $('#gasto-monto').value = gasto?.monto ?? '';
  $('#gasto-descripcion').value = gasto?.descripcion ?? '';
  const categoria = gasto?.categoria_id ?? estado.categorias[0]?.id;
  const radio = formGasto.querySelector(`input[name="categoria_id"][value="${categoria}"]`);
  if (radio) radio.checked = true;

  modalGasto.showModal();
  $('#gasto-monto').focus();
}

formGasto.addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = $('#gasto-error');
  const monto = $('#gasto-monto');
  const fecha = $('#gasto-fecha');
  const datos = new FormData(formGasto);

  // Validación en el cliente (el servidor vuelve a validar todo)
  const valorMonto = Number(monto.value);
  if (!monto.value || !(valorMonto > 0)) {
    monto.setAttribute('aria-invalid', 'true');
    monto.focus();
    return mostrarErrorForm(errorEl, 'Ingresá un monto mayor a 0.');
  }
  if (!fecha.value || fecha.value > hoyAR()) {
    fecha.setAttribute('aria-invalid', 'true');
    fecha.focus();
    return mostrarErrorForm(errorEl, 'Elegí una fecha válida (no puede ser futura).');
  }

  const body = {
    monto: valorMonto,
    categoria_id: Number(datos.get('categoria_id')),
    descripcion: datos.get('descripcion'),
    fecha: fecha.value,
  };

  const boton = $('#gasto-guardar');
  boton.disabled = true;
  try {
    if (estado.editandoId) {
      await api('PUT', `/api/gastos/${estado.editandoId}`, body);
      toast('Gasto actualizado');
    } else {
      await api('POST', '/api/gastos', body);
      toast(`Gasto de ${pesos(valorMonto)} agregado`);
    }
    modalGasto.close();
    await refrescar();
  } catch (err) {
    mostrarErrorForm(errorEl, err.message);
  } finally {
    boton.disabled = false;
  }
});

for (const input of $$('#form-gasto input')) {
  input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
}

async function eliminarGasto(g) {
  const ok = await confirmar({
    titulo: '¿Eliminar este gasto?',
    mensaje: `Se va a borrar "${g.descripcion || g.categoria}" de ${pesos(g.monto)} del ${fechaCorta(g.fecha)}. Esta acción no se puede deshacer.`,
  });
  if (!ok) return;
  try {
    await api('DELETE', `/api/gastos/${g.id}`);
    toast('Gasto eliminado');
    await refrescar();
  } catch (err) {
    mostrarError(err);
  }
}

$('#btn-nuevo').addEventListener('click', () => abrirModalGasto());
$('#fab-nuevo').addEventListener('click', () => abrirModalGasto());

// =========================================================
// PRESUPUESTO
// =========================================================

const modalPresupuesto = $('#modal-presupuesto');

$('#btn-presupuesto').addEventListener('click', () => {
  $('#presupuesto-monto').value = estado.resumen?.presupuesto ?? '';
  mostrarErrorForm($('#presupuesto-error'), '');
  modalPresupuesto.showModal();
  $('#presupuesto-monto').select();
});

$('#form-presupuesto').addEventListener('submit', async (e) => {
  e.preventDefault();
  const valor = Number($('#presupuesto-monto').value);
  if (!(valor > 0)) return mostrarErrorForm($('#presupuesto-error'), 'Ingresá un monto mayor a 0.');
  try {
    await api('PUT', '/api/resumen/presupuesto', { presupuesto: valor });
    modalPresupuesto.close();
    toast(`Presupuesto actualizado a ${pesos(valor)}`);
    await cargarResumen();
  } catch (err) {
    mostrarErrorForm($('#presupuesto-error'), err.message);
  }
});

// =========================================================
// GENERAL
// =========================================================

// Botones "Cancelar" / ✕ de los modales y click fuera. Esc cierra solo (comportamiento nativo de <dialog>).
for (const dialogo of [modalGasto, modalPresupuesto]) {
  cerrarAlClickFuera(dialogo);
  for (const b of $$('[data-cerrar]', dialogo)) b.addEventListener('click', () => dialogo.close());
}

function mostrarErrorForm(nodo, mensaje) {
  nodo.textContent = mensaje;
  nodo.hidden = !mensaje;
}

function mostrarError(err) {
  if (err.redirigiendo) return;
  console.error(err);
  toast(err.message || 'Ocurrió un error', 'error');
}

async function refrescar() {
  await Promise.all([cargarResumen(), cargarGastos()]);
}

$('#btn-salir').addEventListener('click', salir);
sombraAlScrollear($('#topbar'));

// Atajo de teclado: "n" abre un gasto nuevo (si no se está escribiendo)
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest('input, select, textarea, dialog[open]')) return;
  e.preventDefault();
  abrirModalGasto();
});

// ---------- Inicio ----------
async function iniciar() {
  try {
    const [{ usuario }, { categorias }] = await Promise.all([
      api('GET', '/api/auth/me'),
      api('GET', '/api/categorias'),
    ]);
    estado.usuario = usuario;
    estado.categorias = categorias;

    const primerNombre = usuario.nombre.split(' ')[0];
    $('#nombre-usuario').textContent = usuario.nombre;
    $('#avatar').textContent = iniciales(usuario.nombre);
    $('#saludo').textContent = `Hola, ${primerNombre} 👋`;

    renderChipsCategorias();
    await refrescar();
  } catch (err) {
    mostrarError(err);
  }
}

iniciar();
