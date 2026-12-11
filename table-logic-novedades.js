// ============================================================
// Lógica del módulo NOVEDADES
// Carga 1 o 2 archivos .xlsx, lee las filas desde las columnas
// B hasta la T (obviando la columna A y la columna Q), permite
// filtrar por cada columna y exportar la información filtrada.
// ============================================================

// Columnas del Excel (índice 0-based):
//   A = 0  -> IGNORAR
//   B = 1  -> SUPERVISOR
//   C = 2  -> CODIGO
//   D = 3  -> NOMBRE
//   E = 4  -> CEDULA
//   F = 5  -> NOVEDAD
//   G = 6  -> TRANSPORTE
//   H = 7  -> CORRERÍA
//   I = 8  -> OBSERVACIÓN
//   J = 9  -> ANTIGÜEDAD
//   K = 10 -> SUPERVISOR DE ZONA
//   L = 11 -> FECHA
//   M = 12 -> CARGO
//   N = 13 -> CORRERIA BONO
//   O = 14 -> PESO BONO
//   P = 15 -> No Hacen Bono
//   Q = 16 -> IGNORAR
//   R = 17 -> TRANS DISPONIBLE
//   S = 18 -> MOTOS A PIE
//   T = 19 -> TRANSPORTE REPARTO

const NOVEDADES_COLUMNS = [
    { key: 'supervisor',        header: 'SUPERVISOR',         excelIndex: 1  },
    { key: 'codigo',            header: 'CODIGO',             excelIndex: 2  },
    { key: 'nombre',            header: 'NOMBRE',             excelIndex: 3  },
    { key: 'cedula',            header: 'CEDULA',             excelIndex: 4  },
    { key: 'novedad',           header: 'NOVEDAD',            excelIndex: 5  },
    { key: 'transporte',        header: 'TRANSPORTE',         excelIndex: 6  },
    { key: 'correria',          header: 'CORRERÍA',           excelIndex: 7  },
    { key: 'observacion',       header: 'OBSERVACIÓN',        excelIndex: 8  },
    { key: 'antiguedad',        header: 'ANTIGÜEDAD',         excelIndex: 9  },
    { key: 'supervisor_zona',   header: 'SUPERVISOR DE ZONA', excelIndex: 10 },
    { key: 'fecha',             header: 'FECHA',              excelIndex: 11 },
    { key: 'cargo',             header: 'CARGO',              excelIndex: 12 },
    { key: 'correria_bono',     header: 'CORRERIA BONO',      excelIndex: 13 },
    { key: 'peso_bono',         header: 'PESO BONO',          excelIndex: 14 },
    { key: 'no_hacen_bono',     header: 'No Hacen Bono',      excelIndex: 15 },
    { key: 'trans_disponible',  header: 'TRANS DISPONIBLE',   excelIndex: 17 },
    { key: 'motos_a_pie',       header: 'MOTOS A PIE',        excelIndex: 18 },
    { key: 'transporte_reparto',header: 'TRANSPORTE REPARTO', excelIndex: 19 }
];

const NOVEDADES_TABLE = 'novedades';

let novedadesData = [];        // TODAS las filas (global de la tabla)
let novedadesFiltered = [];    // Filas tras aplicar filtros
let novedadesFechas = [];      // Lista de fechas únicas (desc) global
let novedadesFechaActiva = null; // Fecha seleccionada mediante chip (opcional)
let novedadesMostrandoReciente = true; // true = vista inicial por defecto (última fecha)

// ---------- Cliente Supabase ----------
// Se usa el cliente global creado por config.js. Si no existe, se intenta
// crear a partir de SUPABASE_CONFIG (si estuviera disponible).
function getSupabaseClient() {
    if (window.supabase && typeof window.supabase.from === 'function') {
        return window.supabase;
    }
    if (typeof supabase !== 'undefined' && supabase && typeof supabase.from === 'function') {
        return supabase;
    }
    if (typeof window.supabase !== 'undefined' && window.supabase && window.supabase.createClient) {
        return window.supabase;
    }
    if (typeof SUPABASE_CONFIG !== 'undefined' && window.supabase && window.supabase.createClient) {
        return window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey);
    }
    return null;
}

// ---------- Utilidades de fecha ----------
// Convierte un valor de la columna L (número serial de Excel, texto dd/mm/yyyy, ISO, etc.)
// a formato ISO YYYY-MM-DD. Devuelve null si no se puede interpretar.
function normalizarFechaISO(value) {
    if (value === null || value === undefined || value === '') return null;

    // Si ya viene como Date
    if (value instanceof Date && !isNaN(value)) {
        return value.toISOString().split('T')[0];
    }

    // Serial numérico de Excel (días desde 1899-12-30)
    if (typeof value === 'number' && isFinite(value)) {
        const ms = Math.round((value - 25569) * 86400 * 1000);
        const d = new Date(ms);
        return isNaN(d) ? null : d.toISOString().split('T')[0];
    }

    const str = String(value).trim();

    // dd/mm/yyyy o dd-mm-yyyy (o yyyy/mm/dd)
    let m = str.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (m) {
        let [, a, b, y] = m;
        if (y.length === 2) y = '20' + y;
        // Si el primer bloque es de 4 dígitos, es yyyy/mm/dd
        if (a.length === 4) {
            return `${a}-${b.padStart(2, '0')}-${y.padStart(2, '0')}`;
        }
        // dd/mm/yyyy
        return `${y}-${b.padStart(2, '0')}-${a.padStart(2, '0')}`;
    }

    // Serial numérico en texto (p.ej. "45678")
    if (/^\d+(\.\d+)?$/.test(str)) {
        return normalizarFechaISO(Number(str));
    }

    // Fallback a parseo nativo
    const parsed = new Date(str);
    return isNaN(parsed) ? null : parsed.toISOString().split('T')[0];
}

// ---------- UI helpers ----------
function showNovedadesMessage(text, type = 'info') {
    const div = document.createElement('div');
    div.className = `message message-${type}`;
    div.textContent = text;
    document.body.appendChild(div);
    setTimeout(() => {
        div.classList.add('fade-out');
        setTimeout(() => div.remove(), 300);
    }, 3000);
}

// ---------- Carga de archivos ----------
document.addEventListener('DOMContentLoaded', function () {
    const fileInput = document.getElementById('novedadesFileInput');
    const loadBtn = document.getElementById('novedadesLoadBtn');
    const exportBtn = document.getElementById('novedadesExportBtn');
    const refreshBtn = document.getElementById('novedadesRefreshBtn');
    const searchInput = document.getElementById('novedadesSearch');
    const fechaInicioInput = document.getElementById('novedadesFechaInicio');
    const fechaFinInput = document.getElementById('novedadesFechaFin');

    if (loadBtn) {
        loadBtn.addEventListener('click', () => fileInput.click());
    }

    if (fileInput) {
        fileInput.addEventListener('change', handleFilesSelection);
    }

    if (exportBtn) {
        exportBtn.addEventListener('click', exportNovedadesToExcel);
    }

    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => cargarNovedadesDesdeSupabase(true));
    }

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            applyNovedadesFilters();
        });
    }

    if (fechaInicioInput) {
        fechaInicioInput.addEventListener('change', applyNovedadesFilters);
    }

    if (fechaFinInput) {
        fechaFinInput.addEventListener('change', applyNovedadesFilters);
    }

    // Toggle colapsable de filtros
    const filtersHeader = document.getElementById('novedadesFiltersHeader');
    const filtersBox = document.getElementById('novedadesFilters');
    if (filtersHeader && filtersBox) {
        filtersHeader.addEventListener('click', () => {
            const collapsed = filtersBox.classList.toggle('collapsed');
            filtersHeader.classList.toggle('collapsed', collapsed);
        });
    }

    // Análisis XLSX externo (hojas 'charlas y habilitacion' y 'Preoperacional')
    const analisisBtn = document.getElementById('novedadesAnalisisBtn');
    const analisisInput = document.getElementById('novedadesAnalisisFileInput');
    if (analisisBtn && analisisInput) {
        analisisBtn.addEventListener('click', () => analisisInput.click());
        analisisInput.addEventListener('change', (e) => {
            const file = (e.target.files || [])[0];
            if (file) analizarArchivoExterno(file);
            e.target.value = '';
        });
    }

    // Cargar datos ya guardados en Supabase al abrir la página
    cargarNovedadesDesdeSupabase(false);
});

// ---------- Lectura desde Supabase ----------
async function cargarNovedadesDesdeSupabase(mostrarMensaje) {
    const loading = document.getElementById('novedadesLoading');
    if (loading) loading.style.display = 'block';

    const client = getSupabaseClient();
    if (!client) {
        if (loading) loading.style.display = 'none';
        if (mostrarMensaje) {
            showNovedadesMessage('No se pudo inicializar Supabase (revisa config.js).', 'error');
        }
        renderNovedadesTable([]);
        updateNovedadesCount();
        return;
    }

    try {
        const { data, error } = await client
            .from(NOVEDADES_TABLE)
            .select('*')
            .order('fecha', { ascending: false });

        if (error) throw error;

        // Normalizar: quitar columnas internas que no se muestran
        novedadesData = (data || []).map((row) => {
            const obj = {};
            NOVEDADES_COLUMNS.forEach((col) => {
                let v = row[col.key];
                if (col.key === 'fecha' && v) {
                    v = String(v).split('T')[0];
                }
                obj[col.key] = (v === null || v === undefined) ? '' : v;
            });
            return obj;
        });

        buildNovedadesFilters();

        // Calcular fechas únicas globales y preparar vista inicial (última fecha)
        actualizarFechasGlobales();
        novedadesFechaActiva = null;
        novedadesMostrandoReciente = true;

        applyNovedadesFilters();

        if (mostrarMensaje) {
            showNovedadesMessage(`${novedadesData.length} registros cargados desde Supabase.`, 'success');
        }
    } catch (err) {
        showNovedadesMessage('Error al leer desde Supabase: ' + err.message, 'error');
        renderNovedadesTable([]);
        updateNovedadesCount();
    } finally {
        if (loading) loading.style.display = 'none';
    }
}

function handleFilesSelection(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;
    if (files.length > 2) {
        showNovedadesMessage('Puedes cargar máximo 2 archivos. Se usarán los dos primeros.', 'error');
    }
    // Limitar a 2 archivos
    const selected = files.slice(0, 2);
    loadNovedadesFiles(selected);
    // Permite volver a seleccionar los mismos archivos
    event.target.value = '';
}

function loadNovedadesFiles(files) {
    const loading = document.getElementById('novedadesLoading');
    if (loading) loading.style.display = 'block';

    // Reiniciar datos en cada carga
    novedadesData = [];
    let processed = 0;

    files.forEach((file) => {
        if (!/\.(xlsx|xls)$/i.test(file.name)) {
            showNovedadesMessage(`Archivo ignorado (no es Excel): ${file.name}`, 'error');
            processed++;
            if (processed === files.length) finishLoading(files.length - 1);
            return;
        }

        const reader = new FileReader();
        reader.onload = function (e) {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
                // Leer como matriz de filas para preservar índices de columna (A..T)
                const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '', blankrows: false });

                if (rows.length === 0) {
                    showNovedadesMessage(`El archivo está vacío: ${file.name}`, 'error');
                } else {
                    const parsed = parseNovedadesRows(rows, file.name);
                    novedadesData = novedadesData.concat(parsed);
                }
            } catch (err) {
                showNovedadesMessage(`Error al leer ${file.name}: ${err.message}`, 'error');
            } finally {
                processed++;
                if (processed === files.length) {
                    finishLoading(files.length);
                }
            }
        };
        reader.onerror = function () {
            showNovedadesMessage(`No se pudo abrir el archivo: ${file.name}`, 'error');
            processed++;
            if (processed === files.length) finishLoading(files.length - 1);
        };
        reader.readAsArrayBuffer(file);
    });
}

function finishLoading(count) {
    const loading = document.getElementById('novedadesLoading');
    if (loading) loading.style.display = 'none';

    if (novedadesData.length === 0) {
        showNovedadesMessage('No se encontraron registros válidos en los archivos.', 'error');
        renderNovedadesTable([]);
        buildNovedadesFilters();
        updateNovedadesCount();
        return;
    }

    // Mostrar primeros resultados locales mientras se guarda
    buildNovedadesFilters();
    actualizarFechasGlobales();
    novedadesFechaActiva = null;
    novedadesMostrandoReciente = true;
    applyNovedadesFilters();

    showNovedadesMessage(`${novedadesData.length} registros leídos de ${count} archivo(s). Guardando en Supabase...`, 'info');

    // Persistir (upsert puro por fecha + codigo)
    persistirNovedadesEnSupabase(novedadesData);
}

// ---------- Persistencia en Supabase (upsert puro) ----------
async function persistirNovedadesEnSupabase(rows) {
    const client = getSupabaseClient();
    const statusBox = document.getElementById('novedadesSaveStatus');
    const label = document.getElementById('novedadesSaveLabel');
    const bar = document.getElementById('novedadesSaveBar');
    const pct = document.getElementById('novedadesSavePct');

    function setStatus(pctVal, texto, color) {
        if (statusBox) statusBox.style.display = 'block';
        if (bar) bar.style.width = `${Math.max(0, Math.min(100, pctVal))}%`;
        if (bar && color) bar.style.background = color;
        if (pct) pct.textContent = `${Math.round(Math.max(0, Math.min(100, pctVal)))}%`;
        if (label) label.textContent = texto;
    }

    if (!client) {
        setStatus(0, 'No se pudo inicializar Supabase (revisa config.js).', 'linear-gradient(135deg,#ef4444 0%,#dc2626 100%)');
        showNovedadesMessage('No se pudo inicializar Supabase (revisa config.js).', 'error');
        return;
    }

    // Preparar payload: mapear a columnas de la tabla, normalizar fecha y codigo
    const payload = [];
    let omitidos = 0;

    rows.forEach((r) => {
        const fecha = normalizarFechaISO(r.fecha);
        const codigo = (r.codigo === null || r.codigo === undefined) ? '' : String(r.codigo).trim();

        if (!fecha || codigo === '') {
            omitidos++;
            return;
        }

        payload.push({
            fecha,
            codigo,
            supervisor:         coerceCell(r.supervisor),
            nombre:             coerceCell(r.nombre),
            cedula:             coerceCell(r.cedula),
            novedad:            coerceCell(r.novedad),
            transporte:         coerceCell(r.transporte),
            correria:           coerceCell(r.correria),
            observacion:        coerceCell(r.observacion),
            antiguedad:         coerceCell(r.antiguedad),
            supervisor_zona:    coerceCell(r.supervisor_zona),
            cargo:              coerceCell(r.cargo),
            correria_bono:      coerceCell(r.correria_bono),
            peso_bono:          coerceCell(r.peso_bono),
            no_hacen_bono:      coerceCell(r.no_hacen_bono),
            trans_disponible:   coerceCell(r.trans_disponible),
            motos_a_pie:        coerceCell(r.motos_a_pie),
            transporte_reparto: coerceCell(r.transporte_reparto),
            archivo_origen:     r.__archivo || null
        });
    });

    if (payload.length === 0) {
        setStatus(0, 'No hay filas válidas (fecha y código requeridos).', 'linear-gradient(135deg,#ef4444 0%,#dc2626 100%)');
        showNovedadesMessage('No hay filas válidas para guardar (fecha y código son obligatorios).', 'error');
        return;
    }

    setStatus(0, `Guardando 0 de ${payload.length} registros...`, 'linear-gradient(135deg,#10b981 0%,#059669 100%)');

    // Enviar en lotes para evitar payloads gigantes
    const batchSize = 500;
    let guardados = 0;

    try {
        for (let i = 0; i < payload.length; i += batchSize) {
            const batch = payload.slice(i, i + batchSize);

            const { error } = await client.rpc('cargar_novedades', { p_filas: batch });
            if (error) throw error;

            guardados += batch.length;
            const pctVal = (guardados / payload.length) * 100;
            setStatus(pctVal, `Guardando ${guardados} de ${payload.length} registros...`);
        }

        setStatus(100, `Guardado completo: ${guardados} registros${omitidos ? ` (${omitidos} omitidos sin fecha/código)` : ''}.`, 'linear-gradient(135deg,#10b981 0%,#059669 100%)');
        showNovedadesMessage(`${guardados} registros guardados correctamente en Supabase.`, 'success');

        // Recargar desde Supabase para reflejar el estado persistido real
        cargarNovedadesDesdeSupabase(false);
    } catch (err) {
        setStatus(0, 'Error al guardar: ' + err.message, 'linear-gradient(135deg,#ef4444 0%,#dc2626 100%)');
        showNovedadesMessage('Error al guardar en Supabase: ' + err.message, 'error');
    }
}

// Convierte un valor de celda a texto/null apto para columnas TEXT
function coerceCell(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return String(v);
    const s = String(v).trim();
    return s === '' ? null : s;
}

// Detecta si una fila parece ser la de encabezados (contiene textos como SUPERVISOR, CODIGO...)
function isHeaderRow(row) {
    if (!Array.isArray(row)) return false;
    const joined = row.map((c) => String(c || '').trim().toUpperCase()).join('|');
    return joined.includes('SUPERVISOR') && (joined.includes('CODIGO') || joined.includes('CÓDIGO') || joined.includes('CEDULA'));
}

// Convierte una fila (matriz) en un objeto {key: value} usando NOVEDADES_COLUMNS
function rowToObject(row) {
    const obj = {};
    NOVEDADES_COLUMNS.forEach((col) => {
        let value = row[col.excelIndex];
        if (value === undefined || value === null) value = '';
        obj[col.key] = typeof value === 'string' ? value.trim() : value;
    });
    return obj;
}

function parseNovedadesRows(rows, fileName) {
    const result = [];
    rows.forEach((row, index) => {
        if (index === 0 || isHeaderRow(row)) {
            // Se asume que la primera fila es el encabezado; si adicionalmente
            // hay filas de encabezado repetidas se saltan.
            if (index !== 0 && isHeaderRow(row)) return;
            if (index === 0) return; // saltar primera fila siempre (encabezado)
        }

        const obj = rowToObject(row);
        // Ignorar filas totalmente vacías (B..T)
        const hasValue = NOVEDADES_COLUMNS.some((col) => {
            const v = obj[col.key];
            return v !== '' && v !== null && v !== undefined;
        });
        if (!hasValue) return;

        obj.__archivo = fileName; // rastro de origen (opcional)
        result.push(obj);
    });
    return result;
}

// ---------- Fechas únicas globales ----------
// Recalcula novedadesFechas (ordenadas desc) con el conteo por fecha y
// renderiza la lista de chips en el panel.
function actualizarFechasGlobales() {
    const conteo = new Map(); // fecha -> cantidad

    novedadesData.forEach((row) => {
        const f = normalizarFechaISO(row.fecha);
        if (!f) return;
        conteo.set(f, (conteo.get(f) || 0) + 1);
    });

    novedadesFechas = Array.from(conteo.entries())
        .sort((a, b) => b[0].localeCompare(a[0])) // desc
        .map(([fecha, count]) => ({ fecha, count }));

    renderNovedadesDates();
}

function renderNovedadesDates() {
    const container = document.getElementById('novedadesDatesList');
    if (!container) return;
    container.innerHTML = '';

    if (novedadesFechas.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'novedades-dates-empty';
        empty.textContent = 'Aún no hay fechas cargadas.';
        container.appendChild(empty);
        return;
    }

    novedadesFechas.forEach((item) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'novedades-date-chip';
        if (novedadesFechaActiva === item.fecha) chip.classList.add('active');

        const fechaSpan = document.createElement('span');
        fechaSpan.textContent = item.fecha;

        const countSpan = document.createElement('span');
        countSpan.className = 'chip-count';
        countSpan.textContent = item.count;

        chip.appendChild(fechaSpan);
        chip.appendChild(countSpan);

        chip.addEventListener('click', () => seleccionarFecha(item.fecha));

        container.appendChild(chip);
    });
}

// Selecciona una fecha concreta en el panel (clic en chip). Si se vuelve a
// pulsar la misma, se deselecciona y se vuelve a la vista por defecto.
function seleccionarFecha(fecha) {
    if (novedadesFechaActiva === fecha) {
        novedadesFechaActiva = null;
        novedadesMostrandoReciente = true;
    } else {
        novedadesFechaActiva = fecha;
        novedadesMostrandoReciente = false;
    }
    renderNovedadesDates();
    applyNovedadesFilters();
}

// ---------- Filtros dinámicos ----------
function buildNovedadesFilters() {
    const container = document.getElementById('novedadesFilters');
    if (!container) return;
    container.innerHTML = '';

    NOVEDADES_COLUMNS.forEach((col) => {
        const uniqueValues = getUniqueValuesForColumn(col.key);

        const group = document.createElement('div');
        group.className = 'filter-group';

        const label = document.createElement('label');
        label.textContent = col.header;
        label.setAttribute('for', `filter_${col.key}`);

        let control;
        // Si la columna tiene pocos valores distintos, usar select; si no, input de texto
        if (uniqueValues.length > 0 && uniqueValues.length <= 60) {
            control = document.createElement('select');
            control.id = `filter_${col.key}`;
            control.dataset.column = col.key;

            const optAll = document.createElement('option');
            optAll.value = '';
            optAll.textContent = 'Todos';
            control.appendChild(optAll);

            uniqueValues.forEach((val) => {
                const opt = document.createElement('option');
                opt.value = val;
                opt.textContent = val;
                control.appendChild(opt);
            });

            control.addEventListener('change', applyNovedadesFilters);
        } else {
            control = document.createElement('input');
            control.type = 'text';
            control.id = `filter_${col.key}`;
            control.dataset.column = col.key;
            control.placeholder = 'Buscar...';
            control.addEventListener('input', applyNovedadesFilters);
        }

        group.appendChild(label);
        group.appendChild(control);
        container.appendChild(group);
    });
}

function getUniqueValuesForColumn(key) {
    const set = new Set();
    novedadesData.forEach((row) => {
        const val = row[key];
        const str = (val === null || val === undefined) ? '' : String(val).trim();
        if (str !== '') set.add(str);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
}

function normalizeText(text) {
    return String(text ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

function applyNovedadesFilters() {
    const activeFilters = [];

    NOVEDADES_COLUMNS.forEach((col) => {
        const control = document.getElementById(`filter_${col.key}`);
        if (!control) return;
        const value = control.value.trim();
        if (value !== '') {
            activeFilters.push({ key: col.key, value, isExact: control.tagName === 'SELECT' });
        }
    });

    const searchInput = document.getElementById('novedadesSearch');
    const globalQuery = searchInput ? normalizeText(searchInput.value) : '';

    // Rango de fechas (columna fecha). Los inputs date devuelven YYYY-MM-DD.
    const fechaInicioInput = document.getElementById('novedadesFechaInicio');
    const fechaFinInput = document.getElementById('novedadesFechaFin');
    const fechaInicio = fechaInicioInput && fechaInicioInput.value ? fechaInicioInput.value : null;
    const fechaFin = fechaFinInput && fechaFinInput.value ? fechaFinInput.value : null;

    // ¿El usuario está explorando el global? (búsqueda, rango de fechas,
    // filtros de columna o chip de fecha seleccionado)
    const explorandoGlobal =
        globalQuery !== '' ||
        !!fechaInicio || !!fechaFin ||
        activeFilters.length > 0 ||
        !!novedadesFechaActiva;

    // Fecha por defecto (la más reciente) cuando NO se está explorando global
    const fechaMasReciente = novedadesFechas.length > 0 ? novedadesFechas[0].fecha : null;

    novedadesFiltered = novedadesData.filter((row) => {
        const rowFecha = normalizarFechaISO(row.fecha);

        // --- Filtro de fecha ---
        if (!explorandoGlobal) {
            // Vista inicial: SOLO la fecha más reciente
            if (!fechaMasReciente) return false;
            if (rowFecha !== fechaMasReciente) return false;
        } else {
            // Exploración global: aplicar chip de fecha si existe
            if (novedadesFechaActiva) {
                if (rowFecha !== novedadesFechaActiva) return false;
            }
            // Rango de fechas
            if (fechaInicio || fechaFin) {
                if (!rowFecha) return false;
                if (fechaInicio && rowFecha < fechaInicio) return false;
                if (fechaFin && rowFecha > fechaFin) return false;
            }
        }

        // Filtros por columna
        for (const f of activeFilters) {
            const cellVal = row[f.key];
            const cellStr = String(cellVal ?? '').trim();
            if (f.isExact) {
                if (cellStr !== f.value) return false;
            } else {
                if (!normalizeText(cellStr).includes(normalizeText(f.value))) return false;
            }
        }
        // Búsqueda global
        if (globalQuery !== '') {
            const rowText = NOVEDADES_COLUMNS.map((c) => normalizeText(row[c.key])).join(' ');
            if (!rowText.includes(globalQuery)) return false;
        }
        return true;
    });

    novedadesMostrandoReciente = !explorandoGlobal;

    renderNovedadesTable(novedadesFiltered);
    updateNovedadesCount();
}

function clearNovedadesFilters() {
    NOVEDADES_COLUMNS.forEach((col) => {
        const control = document.getElementById(`filter_${col.key}`);
        if (control) control.value = '';
    });
    const searchInput = document.getElementById('novedadesSearch');
    if (searchInput) searchInput.value = '';
    const fechaInicioInput = document.getElementById('novedadesFechaInicio');
    if (fechaInicioInput) fechaInicioInput.value = '';
    const fechaFinInput = document.getElementById('novedadesFechaFin');
    if (fechaFinInput) fechaFinInput.value = '';
    // Reset del chip de fecha y volver a la vista por defecto (más reciente)
    novedadesFechaActiva = null;
    novedadesMostrandoReciente = true;
    renderNovedadesDates();
    applyNovedadesFilters();
}

function updateNovedadesCount() {
    const countEl = document.getElementById('novedadesCount');
    if (!countEl) return;

    const total = novedadesData.length;
    if (novedadesMostrandoReciente && novedadesFechas.length > 0 && !novedadesFechaActiva) {
        const f = novedadesFechas[0].fecha;
        countEl.textContent = `${novedadesFiltered.length} de ${total} registros · última fecha (${f})`;
    } else if (novedadesFechaActiva) {
        countEl.textContent = `${novedadesFiltered.length} de ${total} registros · fecha ${novedadesFechaActiva}`;
    } else {
        countEl.textContent = `${novedadesFiltered.length} de ${total} registros (global)`;
    }
}

// ---------- Tabla ----------
function renderNovedadesTable(data) {
    const container = document.getElementById('novedadesTableContainer');
    if (!container) return;

    if (!data || data.length === 0) {
        container.innerHTML = '<div style="text-align:center;padding:40px;color:#94a3b8;">No hay registros para mostrar. Carga un archivo o ajusta los filtros.</div>';
        return;
    }

    let html = '<table class="data-table compact-table"><thead><tr>';
    html += '<th>#</th>';
    NOVEDADES_COLUMNS.forEach((col) => {
        html += `<th>${escapeHtml(col.header)}</th>`;
    });
    html += '</tr></thead><tbody>';

    data.forEach((row, i) => {
        html += '<tr>';
        html += `<td>${i + 1}</td>`;
        NOVEDADES_COLUMNS.forEach((col) => {
            html += `<td>${escapeHtml(row[col.key])}</td>`;
        });
        html += '</tr>';
    });

    html += '</tbody></table>';
    container.innerHTML = html;
}

function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ---------- Exportación ----------
function exportNovedadesToExcel() {
    if (!novedadesFiltered || novedadesFiltered.length === 0) {
        showNovedadesMessage('No hay datos filtrados para exportar.', 'error');
        return;
    }

    try {
        // Construir filas con encabezados en el orden solicitado
        const exportRows = novedadesFiltered.map((row) => {
            const obj = {};
            NOVEDADES_COLUMNS.forEach((col) => {
                obj[col.header] = row[col.key];
            });
            return obj;
        });

        const worksheet = XLSX.utils.json_to_sheet(exportRows, {
            header: NOVEDADES_COLUMNS.map((c) => c.header)
        });
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Novedades');

        const fecha = new Date().toISOString().split('T')[0];
        const filename = `novedades_${fecha}.xlsx`;
        XLSX.writeFile(workbook, filename);
        showNovedadesMessage(`Archivo ${filename} descargado (${exportRows.length} registros).`, 'success');
    } catch (err) {
        showNovedadesMessage('Error al exportar: ' + err.message, 'error');
    }
}

// ============================================================
// ANÁLISIS XLSX EXTERNO (hojas 'charlas y habilitacion' / 'Preoperacional')
// ------------------------------------------------------------
// Flujo:
//   1. Lee el archivo externo y localiza las 2 hojas (por nombre, sin
//      distinguir mayúsculas/acentos/espacios).
//   2. De cada hoja extrae las columnas:
//        - 'Fecha Habilitación'
//        - 'codigo tecnico'  (hoja 1)  /  'codigo conductor' (hoja 2)
//   3. Comprueba que las fechas del archivo coincidan con fechas ya
//      existentes en la tabla `novedades`. Las que no coinciden se avisan
//      y no se procesan.
//   4. Para las fechas coincidentes, se toman las cédulas de `novedades`
//      y se exportan SOLO aquellas que:
//        - NO aparecen en el archivo externo (ni como codigo tecnico ni
//          como codigo conductor), y
//        - su columna `novedad` es una de las permitidas:
//          APOYO, CAPACITACION, DISPONIBLE, LECTURA, RESTRICCION.
//   5. Exporta un XLSX con columnas:
//        CEDULA | CODIGO | NOMBRE | NOVEDAD | SUPERVISOR ZONA | FECHA
// ============================================================

const NOVEDADES_VALIDAS_ANALISIS = [
    'APOYO', 'CAPACITACION', 'DISPONIBLE', 'LECTURA', 'RESTRICCION'
];

const HOJA_CHARLAS = 'charlas y habilitacion';
const HOJA_PREOPERACIONAL = 'preoperacional';

// Normaliza texto para comparar cabeceras/nombres de hoja:
// minúsculas, sin acentos, espacios colapsados.
function normKey(s) {
    return String(s ?? '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// Normaliza CEDULA/CODIGO a texto comparable: sin espacios, sin .0,
// sin caracteres raros. Las cédulas son numéricas en formato texto.
function normCodigo(v) {
    if (v === null || v === undefined) return '';
    let s = String(v).trim();
    // Quitar ".0" final típico de celdas numéricas leídas por XLSX
    if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
    // Quitar espacios internos
    s = s.replace(/\s+/g, '');
    return s;
}

// Busca el índice de una columna en la fila de encabezados usando un
// matcher de cabeceras. Devuelve -1 si no se encuentra.
function findColumnIndex(headerRow, matcher) {
    if (!Array.isArray(headerRow)) return -1;
    for (let i = 0; i < headerRow.length; i++) {
        const nk = normKey(headerRow[i]);
        if (matcher(nk)) return i;
    }
    return -1;
}

// Localiza la fila de encabezados dentro de las primeras filas (por si hay
// títulos encima). Devuelve el índice de fila o -1.
function findHeaderRowIndex(rows, requiredMatchers) {
    const maxScan = Math.min(rows.length, 20);
    for (let r = 0; r < maxScan; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        const allFound = requiredMatchers.every(
            (m) => findColumnIndex(row, m) !== -1
        );
        if (allFound) return r;
    }
    return -1;
}

// Busca el nombre real de la hoja dentro del workbook según un objetivo
// normalizado (p.ej. 'charlas y habilitacion').
function findSheetName(workbook, targetNorm) {
    const target = normKey(targetNorm);
    return workbook.SheetNames.find((name) => {
        const nk = normKey(name);
        return nk === target || nk.includes(target) || target.includes(nk);
    });
}

// Extrae { fecha, codigo, hoja } de una hoja concreta dadas las cabeceras
// de fecha y código.
function extraerFilasAnalisis(rows, headerRowIndex, colFecha, colCodigo, hojaNombre) {
    const out = [];
    for (let r = headerRowIndex + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;

        const fechaISO = normalizarFechaISO(row[colFecha]);
        const codigo = normCodigo(row[colCodigo]);

        if (!fechaISO || codigo === '') continue;

        out.push({ fecha: fechaISO, codigo, hoja: hojaNombre });
    }
    return out;
}

// Punto de entrada: analiza el archivo externo y exporta el resultado.
async function analizarArchivoExterno(file) {
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
        showNovedadesMessage('El archivo debe ser Excel (.xlsx / .xls).', 'error');
        return;
    }

    let workbook;
    try {
        const buffer = await file.arrayBuffer();
        workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
    } catch (err) {
        showNovedadesMessage('No se pudo leer el archivo: ' + err.message, 'error');
        return;
    }

    // --- 1) Localizar hojas ---
    const nombreHojaCharlas = findSheetName(workbook, HOJA_CHARLAS);
    const nombreHojaPreop = findSheetName(workbook, HOJA_PREOPERACIONAL);

    const faltantesHojas = [];
    if (!nombreHojaCharlas) faltantesHojas.push(HOJA_CHARLAS);
    if (!nombreHojaPreop) faltantesHojas.push(HOJA_PREOPERACIONAL);

    if (faltantesHojas.length > 0) {
        showNovedadesMessage(
            'No se encontraron las hojas requeridas: ' + faltantesHojas.join(', ') +
            '. Hojas disponibles: ' + workbook.SheetNames.join(', '),
            'error'
        );
        return;
    }

    // --- 2) Extraer filas de cada hoja ---
    const matcherFecha = (nk) => nk === 'fecha habilitacion' || nk.startsWith('fecha habilitacion');
    const matcherCodigoTecnico = (nk) => nk.includes('codigo') && nk.includes('tecnico');
    const matcherCodigoConductor = (nk) => nk.includes('codigo') && nk.includes('conductor');

    const extractos = [];

    // Hoja 1: charlas y habilitacion
    {
        const ws = workbook.Sheets[nombreHojaCharlas];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false });
        const hIdx = findHeaderRowIndex(rows, [matcherFecha, matcherCodigoTecnico]);
        if (hIdx === -1) {
            showNovedadesMessage(
                `La hoja "${nombreHojaCharlas}" no tiene las columnas 'Fecha Habilitación' y 'codigo tecnico'.`,
                'error'
            );
            return;
        }
        const headerRow = rows[hIdx];
        const colFecha = findColumnIndex(headerRow, matcherFecha);
        const colCodigo = findColumnIndex(headerRow, matcherCodigoTecnico);
        extractos.push(...extraerFilasAnalisis(rows, hIdx, colFecha, colCodigo, 'charlas y habilitacion'));
    }

    // Hoja 2: Preoperacional
    {
        const ws = workbook.Sheets[nombreHojaPreop];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false });
        const hIdx = findHeaderRowIndex(rows, [matcherFecha, matcherCodigoConductor]);
        if (hIdx === -1) {
            showNovedadesMessage(
                `La hoja "${nombreHojaPreop}" no tiene las columnas 'Fecha Habilitación' y 'codigo conductor'.`,
                'error'
            );
            return;
        }
        const headerRow = rows[hIdx];
        const colFecha = findColumnIndex(headerRow, matcherFecha);
        const colCodigo = findColumnIndex(headerRow, matcherCodigoConductor);
        extractos.push(...extraerFilasAnalisis(rows, hIdx, colFecha, colCodigo, 'Preoperacional'));
    }

    if (extractos.length === 0) {
        showNovedadesMessage('El archivo no contiene filas válidas con Fecha Habilitación y código.', 'error');
        return;
    }

    // --- 3) Cargar TODAS las novedades desde Supabase ---
    const client = getSupabaseClient();
    if (!client) {
        showNovedadesMessage('No se pudo inicializar Supabase (revisa config.js).', 'error');
        return;
    }

    showNovedadesMessage('Analizando contra la tabla de novedades...', 'info');

    let novedadesRows = [];
    try {
        // Solo las columnas que necesitamos
        const { data, error } = await client
            .from(NOVEDADES_TABLE)
            .select('fecha, nombre, codigo, cedula, novedad, supervisor_zona');
        if (error) throw error;
        novedadesRows = data || [];
    } catch (err) {
        showNovedadesMessage('Error al leer novedades desde Supabase: ' + err.message, 'error');
        return;
    }

    // Fechas presentes en novedades (para validar coincidencia)
    const fechasNovedades = new Set();

    novedadesRows.forEach((row) => {
        const f = normalizarFechaISO(row.fecha);
        if (f) fechasNovedades.add(f);
    });

    // --- 4) Comparar fechas y clasificar ---
    // Regla: se exportan las cédulas que SÍ están en `novedades` pero que
    // NO aparecen en el archivo externo, y solo cuando su `novedad` es una
    // de las permitidas (APOYO, CAPACITACION, DISPONIBLE, LECTURA, RESTRICCION).
    const fechasArchivo = Array.from(new Set(extractos.map((e) => e.fecha))).sort();
    const fechasCoincidentes = fechasArchivo.filter((f) => fechasNovedades.has(f));
    const fechasSinCoincidencia = fechasArchivo.filter((f) => !fechasNovedades.has(f));

    const setFechasOk = new Set(fechasCoincidentes);
    // normalizar las novedades válidas a la MISMA forma que normKey()
    // (minúsculas, sin acentos) para que la comparación funcione.
    const validasSet = new Set(NOVEDADES_VALIDAS_ANALISIS.map((n) => normKey(n)));

    // Set de códigos del archivo externo (solo de las fechas coincidentes)
    const codigosArchivo = new Set();
    extractos.forEach((item) => {
        if (setFechasOk.has(item.fecha)) {
            codigosArchivo.add(item.codigo);
        }
    });

    // Filas de novedades restringidas a las fechas coincidentes
    const novedadesEnFechas = novedadesRows.filter(
        (r) => setFechasOk.has(normalizarFechaISO(r.fecha))
    );

    // DIAGNÓSTICO: valores reales de `novedad` en las filas que no están
    // en el archivo, para entender por qué el filtro no coincide.
    (function diagnostico() {
        const conteoNovedadesAusentes = new Map();
        novedadesEnFechas.forEach((row) => {
            const ced = normCodigo(row.cedula);
            if (ced === '') return;
            if (codigosArchivo.has(ced)) return; // solo ausentes
            const raw = (row.novedad ?? '').toString();
            const k = `${JSON.stringify(raw)} | normKey="${normKey(raw)}"`;
            conteoNovedadesAusentes.set(k, (conteoNovedadesAusentes.get(k) || 0) + 1);
        });
        console.group('[ANÁLISIS XLSX] Diagnóstico de novedad en ausentes-en-archivo');
        console.log('Novedades válidas esperadas:', NOVEDADES_VALIDAS_ANALISIS);
        console.log('Valores distintos encontrados (raw | normKey) y su conteo:');
        Array.from(conteoNovedadesAusentes.entries())
            .sort((a, b) => b[1] - a[1])
            .forEach(([k, c]) => console.log(`  ${c.toString().padStart(4)} × ${k}`));
        console.log('Muestra de códigos del archivo (primeros 10):', Array.from(codigosArchivo).slice(0, 10));
        console.log('Muestra de cedulas de novedades en fechas (primeras 10):',
            novedadesEnFechas.map((r) => normCodigo(r.cedula)).filter(Boolean).slice(0, 10));
        console.groupEnd();
    })();

    const reporte = []; // filas para exportar
    let totalNovedadesFechas = 0;
    let ausentesEnArchivo = 0; // cédulas de novedades que NO están en el archivo
    let validas = 0;           // ... y además tienen novedad permitida
    let novedadNoValida = 0;   // ausentes en archivo pero con novedad NO permitida
    let duplicados = 0;        // ausentes repetidos (misma fecha+cédula)

    // Para no duplicar (misma fecha + misma cédula)
    const vistos = new Set();

    novedadesEnFechas.forEach((row) => {
        totalNovedadesFechas++;

        const cedulaNorm = normCodigo(row.cedula);
        if (cedulaNorm === '') return;

        // ¿La cédula de novedades aparece en el archivo externo?
        const estaEnArchivo = codigosArchivo.has(cedulaNorm);

        // Nos interesan SOLO las que NO están en el archivo externo.
        if (estaEnArchivo) return;

        ausentesEnArchivo++;

        const dedupeKey = `${normalizarFechaISO(row.fecha)}|${cedulaNorm}`;
        if (vistos.has(dedupeKey)) {
            duplicados++;
            return;
        }
        vistos.add(dedupeKey);

        const novedadVal = (row.novedad ?? '').toString().trim();
        const novedadKey = normKey(novedadVal);

        // Solo exportar si su novedad está entre las permitidas.
        if (!validasSet.has(novedadKey)) {
            novedadNoValida++;
            return;
        }

        validas++;
        reporte.push({
            cedula: cedulaNorm,
            codigo: coerceCell(row.codigo) || '',
            nombre: coerceCell(row.nombre) || '',
            novedad: novedadVal,
            supervisor_zona: coerceCell(row.supervisor_zona) || '',
            fecha: normalizarFechaISO(row.fecha)
        });
    });

    // --- 5) Mostrar resumen en el panel ---
    renderNovedadesAnalisisResumen({
        totalFilasArchivo: extractos.length,
        totalNovedadesFechas,
        ausentesEnArchivo,
        validas,
        novedadNoValida,
        duplicados,
        fechasCoincidentes,
        fechasSinCoincidencia
    });

    if (reporte.length === 0) {
        showNovedadesMessage(
            'El análisis no generó registros para exportar (revisa fechas y novedades).',
            'info'
        );
        return;
    }

    // --- 6) Exportar XLSX ---
    exportarResultadoAnalisis(reporte, file.name);
}

// Muestra las estadísticas del análisis en el panel superior.
function renderNovedadesAnalisisResumen(stats) {
    const panel = document.getElementById('novedadesAnalisisPanel');
    const cont = document.getElementById('novedadesAnalisisStats');
    const aviso = document.getElementById('novedadesAnalisisAviso');
    if (!panel || !cont) return;

    panel.style.display = 'block';
    cont.innerHTML = '';

    const chips = [
        { label: 'Filas del archivo', value: stats.totalFilasArchivo, cls: '' },
        { label: 'Novedades en fechas', value: stats.totalNovedadesFechas, cls: '' },
        { label: 'No están en archivo', value: stats.ausentesEnArchivo, cls: 'stat-faltante' },
        { label: 'Duplicados', value: stats.duplicados || 0, cls: '' },
        { label: 'Exportables', value: stats.validas, cls: 'stat-valida' },
        { label: 'Novedad no válida', value: stats.novedadNoValida, cls: 'stat-fecha-warn' },
    ];

    chips.forEach((c) => {
        const div = document.createElement('div');
        div.className = 'novedades-stat-chip ' + c.cls;
        div.innerHTML = `<span class="stat-label">${c.label}</span><span class="stat-value">${c.value}</span>`;
        cont.appendChild(div);
    });

    if (stats.fechasSinCoincidencia && stats.fechasSinCoincidencia.length > 0) {
        aviso.style.display = 'block';
        aviso.textContent =
            '⚠ Fechas del archivo sin coincidencia en novedades (no se procesaron): ' +
            stats.fechasSinCoincidencia.join(', ');
    } else {
        aviso.style.display = 'none';
        aviso.textContent = '';
    }
}

// Genera y descarga el XLSX con el resultado del análisis.
function exportarResultadoAnalisis(reporte, nombreOriginal) {
    const headers = ['CEDULA', 'CODIGO', 'NOMBRE', 'NOVEDAD', 'SUPERVISOR ZONA', 'FECHA'];

    const exportRows = reporte.map((r) => ({
        'CEDULA': r.cedula,
        'CODIGO': r.codigo,
        'NOMBRE': r.nombre,
        'NOVEDAD': r.novedad,
        'SUPERVISOR ZONA': r.supervisor_zona,
        'FECHA': r.fecha,
    }));

    try {
        const worksheet = XLSX.utils.json_to_sheet(exportRows, { header: headers });

        // Anchos de columna orientativos
        worksheet['!cols'] = [
            { wch: 16 }, // CEDULA
            { wch: 16 }, // CODIGO
            { wch: 34 }, // NOMBRE
            { wch: 16 }, // NOVEDAD
            { wch: 28 }, // SUPERVISOR ZONA
            { wch: 12 }, // FECHA
        ];

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Analisis');

        const fecha = new Date().toISOString().split('T')[0];
        const base = (nombreOriginal || 'archivo').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_');
        const filename = `analisis_${base}_${fecha}.xlsx`;
        XLSX.writeFile(workbook, filename);

        showNovedadesMessage(
            `Análisis exportado: ${filename} (${exportRows.length} registros).`,
            'success'
        );
    } catch (err) {
        showNovedadesMessage('Error al exportar el análisis: ' + err.message, 'error');
    }
}
