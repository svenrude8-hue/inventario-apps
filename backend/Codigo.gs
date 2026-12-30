/**
 * Backend Google Apps Script para el Sistema de Inventario + Escáner POS
 * ========================================================================
 * Cómo instalarlo en tu hoja de Google Sheets:
 * 1. Crea una hoja nueva en https://sheets.new (ej. "Mi Inventario").
 * 2. Ve al menú: Extensiones > Apps Script.
 * 3. Borra el contenido de Code.gs y pega TODO este archivo.
 * 4. Guarda (Ctrl+S / Cmd+S).
 * 5. (Opcional) Selecciona la función "inicializarHojas" y pulsa "Ejecutar"
 *    para crear las pestañas y formatos de inmediato.
 * 6. Pulsa "Implementar" > "Nueva implementación".
 * 7. Tipo: "Aplicación web".
 *    - Ejecutar como: "Yo" (tu cuenta de Google).
 *    - Quién tiene acceso: "Cualquier persona" (para que la app web/teléfono
 *      pueda leer y descontar stock sin errores de CORS ni logins complejos).
 * 8. Copia la "URL de la aplicación web" (termina en /exec) y pégala en
 *    Configuración dentro de ambas apps.
 *
 * Seguridad recomendada:
 * Si quieres proteger el acceso, define una clave en CLAVE_API abajo
 * y pon la misma clave en la configuración de ambas apps.
 */

const CLAVE_API = ''; // Déjala vacía '' si no deseas clave, o pon ej. 'mi-clave-2026'

const HOJA_PRODUCTOS = 'Productos';
const HOJA_VENTAS = 'Ventas';
const HOJA_RESUMEN = 'Resumen';

const ENCABEZADOS_PRODUCTOS = [
  'id',
  'sku',
  'nombre',
  'categoria',
  'stock',
  'stock_minimo',
  'costo',
  'precio_estimado',
  'notas',
  'actualizado_en'
];

const ENCABEZADOS_VENTAS = [
  'id_venta',
  'fecha',
  'sku',
  'nombre_producto',
  'cantidad',
  'precio_estimado_unit',
  'precio_final_unit',
  'rebaja_unit',
  'total_final',
  'metodo_pago',
  'nota'
];

/**
 * Menú personalizado dentro de Google Sheets
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📦 Inventario App')
    .addItem('Inicializar / reparar pestañas', 'inicializarHojas')
    .addItem('Cargar productos de ejemplo', 'cargarEjemploMenu')
    .addToUi();
}

function cargarEjemploMenu() {
  const res = seedDemoProducts_();
  SpreadsheetApp.getUi().alert(res.message);
}

/**
 * Crea y formatea las hojas Productos, Ventas y Resumen
 */
function inicializarHojas() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Productos
  let shProd = ss.getSheetByName(HOJA_PRODUCTOS);
  if (!shProd) {
    shProd = ss.insertSheet(HOJA_PRODUCTOS);
  }
  if (shProd.getLastRow() === 0) {
    shProd.getRange(1, 1, 1, ENCABEZADOS_PRODUCTOS.length).setValues([ENCABEZADOS_PRODUCTOS]);
  }
  shProd.getRange(1, 1, 1, ENCABEZADOS_PRODUCTOS.length)
    .setBackground('#175943')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('left');
  shProd.setFrozenRows(1);
  shProd.getRange('E2:F1000').setNumberFormat('0');
  shProd.getRange('G2:H1000').setNumberFormat('$#,##0');
  shProd.setColumnWidths(1, 1, 120);
  shProd.setColumnWidths(2, 1, 130);
  shProd.setColumnWidths(3, 1, 240);
  shProd.setColumnWidths(4, 1, 140);
  shProd.setColumnWidths(5, 2, 95);
  shProd.setColumnWidths(7, 2, 130);
  shProd.setColumnWidths(9, 1, 220);
  shProd.setColumnWidths(10, 1, 160);

  // 2. Ventas
  let shVentas = ss.getSheetByName(HOJA_VENTAS);
  if (!shVentas) {
    shVentas = ss.insertSheet(HOJA_VENTAS);
  }
  if (shVentas.getLastRow() === 0) {
    shVentas.getRange(1, 1, 1, ENCABEZADOS_VENTAS.length).setValues([ENCABEZADOS_VENTAS]);
  }
  shVentas.getRange(1, 1, 1, ENCABEZADOS_VENTAS.length)
    .setBackground('#1C2120')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setHorizontalAlignment('left');
  shVentas.setFrozenRows(1);
  shVentas.getRange('E2:E5000').setNumberFormat('0');
  shVentas.getRange('F2:I5000').setNumberFormat('$#,##0');
  shVentas.setColumnWidths(1, 1, 130);
  shVentas.setColumnWidths(2, 1, 160);
  shVentas.setColumnWidths(3, 1, 125);
  shVentas.setColumnWidths(4, 1, 220);
  shVentas.setColumnWidths(5, 1, 80);
  shVentas.setColumnWidths(6, 4, 135);
  shVentas.setColumnWidths(10, 1, 125);
  shVentas.setColumnWidths(11, 1, 220);

  // 3. Resumen con fórmulas automáticas
  let shRes = ss.getSheetByName(HOJA_RESUMEN);
  if (!shRes) {
    shRes = ss.insertSheet(HOJA_RESUMEN);
  }
  shRes.clear();
  const filasResumen = [
    ['RESUMEN DEL INVENTARIO Y VENTAS', 'VALOR'],
    ['Total de referencias (SKUs)', '=COUNTA(Productos!B2:B1000)'],
    ['Unidades totales en stock', '=SUM(Productos!E2:E1000)'],
    ['Productos con stock bajo', '=SUMPRODUCT((Productos!B2:B1000<>"")*(Productos!E2:E1000<=Productos!F2:F1000))'],
    ['Valor inventario (a costo)', '=SUMPRODUCT(Productos!E2:E1000, Productos!G2:G1000)'],
    ['Valor inventario (a precio estimado)', '=SUMPRODUCT(Productos!E2:E1000, Productos!H2:H1000)'],
    ['', ''],
    ['Unidades vendidas', '=SUM(Ventas!E2:E5000)'],
    ['Ingresos estimados (precio lista)', '=SUMPRODUCT(Ventas!E2:E5000, Ventas!F2:F5000)'],
    ['Ingresos reales cobrados', '=SUM(Ventas!I2:I5000)'],
    ['Total rebajas / descuentos otorgados', '=SUMPRODUCT(Ventas!E2:E5000, Ventas!H2:H5000)']
  ];
  shRes.getRange(1, 1, filasResumen.length, 2).setValues(filasResumen);
  shRes.getRange('A1:B1').setBackground('#175943').setFontColor('#ffffff').setFontWeight('bold');
  shRes.getRange('A2:A11').setFontWeight('bold');
  shRes.getRange('B2:B4').setNumberFormat('0');
  shRes.getRange('B5:B6').setNumberFormat('$#,##0');
  shRes.getRange('B8').setNumberFormat('0');
  shRes.getRange('B9:B11').setNumberFormat('$#,##0');
  shRes.setColumnWidth(1, 320);
  shRes.setColumnWidth(2, 180);

  return { ok: true, message: 'Pestañas Productos, Ventas y Resumen listas.' };
}

/**
 * Verificar clave API opcional
 */
function verificarClave_(token) {
  if (!CLAVE_API) return true;
  return String(token || '') === String(CLAVE_API);
}

/**
 * Respuesta JSON estándar
 */
function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET endpoint: leer productos, ventas o probar conexión
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    if (!verificarClave_(params.key)) {
      return jsonResponse_({ ok: false, error: 'Clave API inválida.' });
    }

    const action = params.action || 'syncAll';
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSheetsExist_(ss);

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'listProducts') {
      return jsonResponse_({
        ok: true,
        products: getProducts_(ss),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl()
      });
    }

    if (action === 'listSales') {
      return jsonResponse_({
        ok: true,
        sales: getSales_(ss),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl()
      });
    }

    return jsonResponse_({
      ok: true,
      products: getProducts_(ss),
      sales: getSales_(ss),
      sheetName: ss.getName(),
      sheetUrl: ss.getUrl(),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err.message || err) });
  }
}

/**
 * POST endpoint: crear/editar/eliminar productos, ajustar stock, registrar y anular ventas
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    if (!verificarClave_(body.key)) {
      return jsonResponse_({ ok: false, error: 'Clave API inválida.' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSheetsExist_(ss);
    const action = body.action;

    switch (action) {
      case 'addProduct':
        return jsonResponse_(addProduct_(ss, body.product || {}));
      case 'updateProduct':
        return jsonResponse_(updateProduct_(ss, body.product || {}));
      case 'deleteProduct':
        return jsonResponse_(deleteProduct_(ss, body.id || body.sku));
      case 'adjustStock':
        return jsonResponse_(adjustStock_(ss, body.id || body.sku, Number(body.delta || 0)));
      case 'recordSale':
        return jsonResponse_(recordSale_(ss, body.sale || {}));
      case 'voidSale':
        return jsonResponse_(voidSale_(ss, body.id_venta));
      case 'importProducts':
        return jsonResponse_(importProducts_(ss, body.products || []));
      case 'seedDemo':
        return jsonResponse_(seedDemoProducts_());
      default:
        return jsonResponse_({ ok: false, error: 'Acción no reconocida: ' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function ensureSheetsExist_(ss) {
  if (!ss.getSheetByName(HOJA_PRODUCTOS) || !ss.getSheetByName(HOJA_VENTAS)) {
    inicializarHojas();
  }
}

function getProducts_(ss) {
  const sh = ss.getSheetByName(HOJA_PRODUCTOS);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const values = sh.getRange(2, 1, lastRow - 1, ENCABEZADOS_PRODUCTOS.length).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (!r[0] && !r[1] && !r[2]) continue;
    out.push({
      id: String(r[0]),
      sku: String(r[1]),
      nombre: String(r[2]),
      categoria: String(r[3] || 'General'),
      stock: Number(r[4] || 0),
      stock_minimo: Number(r[5] || 0),
      costo: Number(r[6] || 0),
      precio_estimado: Number(r[7] || 0),
      notas: String(r[8] || ''),
      actualizado_en: r[9] ? new Date(r[9]).toISOString() : ''
    });
  }
  return out;
}

function getSales_(ss) {
  const sh = ss.getSheetByName(HOJA_VENTAS);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const values = sh.getRange(2, 1, lastRow - 1, ENCABEZADOS_VENTAS.length).getValues();
  const out = [];
  for (let i = values.length - 1; i >= 0; i--) {
    const r = values[i];
    if (!r[0] && !r[2]) continue;
    out.push({
      id_venta: String(r[0]),
      fecha: r[1] ? new Date(r[1]).toISOString() : '',
      sku: String(r[2]),
      nombre_producto: String(r[3]),
      cantidad: Number(r[4] || 0),
      precio_estimado_unit: Number(r[5] || 0),
      precio_final_unit: Number(r[6] || 0),
      rebaja_unit: Number(r[7] || 0),
      total_final: Number(r[8] || 0),
      metodo_pago: String(r[9] || 'Efectivo'),
      nota: String(r[10] || '')
    });
  }
  return out.slice(0, 300);
}

function findProductRow_(sh, idOrSku) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return -1;
  const target = String(idOrSku || '').trim().toLowerCase();
  const rows = sh.getRange(2, 1, lastRow - 1, 2).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toLowerCase() === target ||
        String(rows[i][1]).trim().toLowerCase() === target) {
      return i + 2;
    }
  }
  return -1;
}

function addProduct_(ss, p) {
  const sh = ss.getSheetByName(HOJA_PRODUCTOS);
  const sku = String(p.sku || '').trim();
  const nombre = String(p.nombre || '').trim();
  if (!sku || !nombre) {
    return { ok: false, error: 'SKU y nombre son obligatorios.' };
  }
  if (findProductRow_(sh, sku) !== -1) {
    return { ok: false, error: 'Ya existe un producto con el código ' + sku };
  }
  const now = new Date().toISOString();
  const id = String(p.id || ('P-' + Date.now().toString(36).toUpperCase()));
  const row = [
    id,
    sku,
    nombre,
    String(p.categoria || 'General'),
    Number(p.stock || 0),
    Number(p.stock_minimo || 3),
    Number(p.costo || 0),
    Number(p.precio_estimado || 0),
    String(p.notas || ''),
    now
  ];
  sh.appendRow(row);
  return { ok: true, product: rowToProduct_(row), products: getProducts_(ss) };
}

function updateProduct_(ss, p) {
  const sh = ss.getSheetByName(HOJA_PRODUCTOS);
  const rowIdx = findProductRow_(sh, p.id || p.originalSku || p.sku);
  if (rowIdx === -1) {
    return { ok: false, error: 'Producto no encontrado.' };
  }
  const existing = sh.getRange(rowIdx, 1, 1, ENCABEZADOS_PRODUCTOS.length).getValues()[0];
  const now = new Date().toISOString();
  const updated = [
    existing[0],
    String(p.sku !== undefined ? p.sku : existing[1]).trim(),
    String(p.nombre !== undefined ? p.nombre : existing[2]).trim(),
    String(p.categoria !== undefined ? p.categoria : existing[3]),
    Number(p.stock !== undefined ? p.stock : existing[4]),
    Number(p.stock_minimo !== undefined ? p.stock_minimo : existing[5]),
    Number(p.costo !== undefined ? p.costo : existing[6]),
    Number(p.precio_estimado !== undefined ? p.precio_estimado : existing[7]),
    String(p.notas !== undefined ? p.notas : existing[8]),
    now
  ];
  sh.getRange(rowIdx, 1, 1, ENCABEZADOS_PRODUCTOS.length).setValues([updated]);
  return { ok: true, product: rowToProduct_(updated), products: getProducts_(ss) };
}

function deleteProduct_(ss, idOrSku) {
  const sh = ss.getSheetByName(HOJA_PRODUCTOS);
  const rowIdx = findProductRow_(sh, idOrSku);
  if (rowIdx === -1) {
    return { ok: false, error: 'Producto no encontrado.' };
  }
  sh.deleteRow(rowIdx);
  return { ok: true, products: getProducts_(ss) };
}

function adjustStock_(ss, idOrSku, delta) {
  const sh = ss.getSheetByName(HOJA_PRODUCTOS);
  const rowIdx = findProductRow_(sh, idOrSku);
  if (rowIdx === -1) {
    return { ok: false, error: 'Producto no encontrado.' };
  }
  const current = Number(sh.getRange(rowIdx, 5).getValue() || 0);
  const next = Math.max(0, current + Number(delta || 0));
  sh.getRange(rowIdx, 5).setValue(next);
  sh.getRange(rowIdx, 10).setValue(new Date().toISOString());
  return { ok: true, stock: next, products: getProducts_(ss) };
}

function recordSale_(ss, sale) {
  const items = sale.items || [];
  if (!items.length) {
    return { ok: false, error: 'No hay productos en la venta.' };
  }

  const shProd = ss.getSheetByName(HOJA_PRODUCTOS);
  const shVentas = ss.getSheetByName(HOJA_VENTAS);
  const idVenta = sale.id_venta || ('V-' + Date.now().toString(36).toUpperCase());
  const fecha = new Date().toISOString();
  const metodo = String(sale.metodo_pago || 'Efectivo');
  const notaGeneral = String(sale.nota || '');

  // Validar stock primero antes de descontar
  const matchedRows = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const rowIdx = findProductRow_(shProd, it.id || it.sku);
    if (rowIdx === -1) {
      return { ok: false, error: 'Producto no encontrado: ' + (it.sku || it.nombre) };
    }
    const qty = Number(it.cantidad || 1);
    const currentStock = Number(shProd.getRange(rowIdx, 5).getValue() || 0);
    if (qty <= 0) {
      return { ok: false, error: 'Cantidad inválida para ' + (it.sku || it.nombre) };
    }
    if (currentStock < qty) {
      return {
        ok: false,
        error: 'Stock insuficiente para ' + it.nombre + ' (disponible: ' + currentStock + ').'
      };
    }
    matchedRows.push({ item: it, rowIdx: rowIdx, currentStock: currentStock });
  }

  // Descontar inventario y registrar filas de venta
  const rowsToAppend = [];
  for (let i = 0; i < matchedRows.length; i++) {
    const m = matchedRows[i];
    const it = m.item;
    const qty = Number(it.cantidad || 1);
    const estUnit = Number(it.precio_estimado_unit || 0);
    const finUnit = Number(it.precio_final_unit !== undefined ? it.precio_final_unit : estUnit);
    const rebajaUnit = estUnit - finUnit;
    const totalFinal = finUnit * qty;

    shProd.getRange(m.rowIdx, 5).setValue(m.currentStock - qty);
    shProd.getRange(m.rowIdx, 10).setValue(fecha);

    rowsToAppend.push([
      idVenta,
      fecha,
      String(it.sku),
      String(it.nombre),
      qty,
      estUnit,
      finUnit,
      rebajaUnit,
      totalFinal,
      metodo,
      String(it.nota || notaGeneral)
    ]);
  }

  if (rowsToAppend.length > 0) {
    shVentas.getRange(shVentas.getLastRow() + 1, 1, rowsToAppend.length, ENCABEZADOS_VENTAS.length)
      .setValues(rowsToAppend);
  }

  return {
    ok: true,
    id_venta: idVenta,
    products: getProducts_(ss),
    sales: getSales_(ss)
  };
}

function voidSale_(ss, idVenta) {
  const shProd = ss.getSheetByName(HOJA_PRODUCTOS);
  const shVentas = ss.getSheetByName(HOJA_VENTAS);
  const lastRow = shVentas.getLastRow();
  if (lastRow < 2) return { ok: false, error: 'No hay ventas registradas.' };

  const target = String(idVenta || '').trim();
  const data = shVentas.getRange(2, 1, lastRow - 1, ENCABEZADOS_VENTAS.length).getValues();
  const toDelete = [];
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === target) {
      toDelete.push({ rowIdx: i + 2, sku: data[i][2], qty: Number(data[i][4] || 0) });
    }
  }
  if (!toDelete.length) {
    return { ok: false, error: 'Venta no encontrada: ' + target };
  }

  // Restaurar stock
  for (let i = 0; i < toDelete.length; i++) {
    const prodRow = findProductRow_(shProd, toDelete[i].sku);
    if (prodRow !== -1) {
      const curr = Number(shProd.getRange(prodRow, 5).getValue() || 0);
      shProd.getRange(prodRow, 5).setValue(curr + toDelete[i].qty);
      shProd.getRange(prodRow, 10).setValue(new Date().toISOString());
    }
  }

  // Eliminar filas de abajo hacia arriba
  for (let i = toDelete.length - 1; i >= 0; i--) {
    shVentas.deleteRow(toDelete[i].rowIdx);
  }

  return {
    ok: true,
    products: getProducts_(ss),
    sales: getSales_(ss)
  };
}

function importProducts_(ss, products) {
  const sh = ss.getSheetByName(HOJA_PRODUCTOS);
  const now = new Date().toISOString();
  let added = 0;
  let updated = 0;

  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    if (!p.sku || !p.nombre) continue;
    const rowIdx = findProductRow_(sh, p.sku);
    if (rowIdx !== -1) {
      const existing = sh.getRange(rowIdx, 1, 1, ENCABEZADOS_PRODUCTOS.length).getValues()[0];
      sh.getRange(rowIdx, 1, 1, ENCABEZADOS_PRODUCTOS.length).setValues([[
        existing[0],
        String(p.sku).trim(),
        String(p.nombre).trim(),
        String(p.categoria || existing[3] || 'General'),
        Number(p.stock !== undefined ? p.stock : existing[4]),
        Number(p.stock_minimo !== undefined ? p.stock_minimo : existing[5]),
        Number(p.costo !== undefined ? p.costo : existing[6]),
        Number(p.precio_estimado !== undefined ? p.precio_estimado : existing[7]),
        String(p.notas !== undefined ? p.notas : existing[8]),
        now
      ]]);
      updated++;
    } else {
      sh.appendRow([
        String(p.id || ('P-' + Date.now().toString(36).toUpperCase() + '-' + i)),
        String(p.sku).trim(),
        String(p.nombre).trim(),
        String(p.categoria || 'General'),
        Number(p.stock || 0),
        Number(p.stock_minimo || 3),
        Number(p.costo || 0),
        Number(p.precio_estimado || 0),
        String(p.notas || ''),
        now
      ]);
      added++;
    }
  }
  return { ok: true, added: added, updated: updated, products: getProducts_(ss) };
}

function seedDemoProducts_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheetsExist_(ss);
  const demo = [
    { sku: 'CAM-NEG-M', nombre: 'Camiseta algodón negra (M)', categoria: 'Ropa', stock: 18, stock_minimo: 5, costo: 24000, precio_estimado: 49000, notas: 'Algodón 180g' },
    { sku: 'GOR-OLI-U', nombre: 'Gorra drill verde oliva', categoria: 'Accesorios', stock: 12, stock_minimo: 4, costo: 16000, precio_estimado: 35000, notas: 'Talla única ajustable' },
    { sku: 'TER-INO-500', nombre: 'Termo térmico inox 500 ml', categoria: 'Hogar', stock: 9, stock_minimo: 3, costo: 28000, precio_estimado: 58000, notas: 'Doble pared frío/calor' },
    { sku: 'CAF-ESP-340', nombre: 'Café especial Huila 340 g', categoria: 'Alimentos', stock: 24, stock_minimo: 6, costo: 18500, precio_estimado: 32000, notas: 'Tostión media en grano' },
    { sku: 'LIB-KRA-A5', nombre: 'Libreta kraft pasta dura A5', categoria: 'Papelería', stock: 3, stock_minimo: 5, costo: 9500, precio_estimado: 22000, notas: '120 hojas punteadas' },
    { sku: 'AUD-BT-MINI', nombre: 'Audífonos Bluetooth compactos', categoria: 'Tecnología', stock: 6, stock_minimo: 2, costo: 42000, precio_estimado: 89000, notas: 'Estuche USB-C' }
  ];
  const res = importProducts_(ss, demo);
  return { ok: true, message: 'Listo: ' + res.added + ' creados, ' + res.updated + ' actualizados.', products: res.products };
}

function rowToProduct_(r) {
  return {
    id: String(r[0]),
    sku: String(r[1]),
    nombre: String(r[2]),
    categoria: String(r[3]),
    stock: Number(r[4]),
    stock_minimo: Number(r[5]),
    costo: Number(r[6]),
    precio_estimado: Number(r[7]),
    notas: String(r[8]),
    actualizado_en: String(r[9])
  };
}
