/**
 * Cliente compartido para ambas apps (Inventario + Escáner POS)
 * Soporta:
 *  - Modo Conectado: Google Sheets vía Web App de Apps Script (Codigo.gs)
 *  - Modo Demo Local: localStorage compartido en tiempo real entre pestañas
 */

(function (global) {
  const CONFIG_KEY = 'inv_sheets_config_v1';
  const PRODUCTS_KEY = 'inv_local_products_v1';
  const SALES_KEY = 'inv_local_sales_v1';

  const DEFAULT_PRODUCTS = [
    {
      id: 'P-DEMO-1',
      sku: 'CAM-NEG-M',
      nombre: 'Camiseta algodón negra (M)',
      categoria: 'Ropa',
      stock: 18,
      stock_minimo: 5,
      costo: 24000,
      precio_estimado: 49000,
      notas: 'Algodón 180g, corte recto',
      actualizado_en: new Date().toISOString()
    },
    {
      id: 'P-DEMO-2',
      sku: 'GOR-OLI-U',
      nombre: 'Gorra drill verde oliva',
      categoria: 'Accesorios',
      stock: 12,
      stock_minimo: 4,
      costo: 16000,
      precio_estimado: 35000,
      notas: 'Talla única ajustable',
      actualizado_en: new Date().toISOString()
    },
    {
      id: 'P-DEMO-3',
      sku: 'TER-INO-500',
      nombre: 'Termo térmico inox 500 ml',
      categoria: 'Hogar',
      stock: 9,
      stock_minimo: 3,
      costo: 28000,
      precio_estimado: 58000,
      notas: 'Doble pared frío/calor',
      actualizado_en: new Date().toISOString()
    },
    {
      id: 'P-DEMO-4',
      sku: 'CAF-ESP-340',
      nombre: 'Café especial Huila 340 g',
      categoria: 'Alimentos',
      stock: 24,
      stock_minimo: 6,
      costo: 18500,
      precio_estimado: 32000,
      notas: 'Tostión media en grano',
      actualizado_en: new Date().toISOString()
    },
    {
      id: 'P-DEMO-5',
      sku: 'LIB-KRA-A5',
      nombre: 'Libreta kraft pasta dura A5',
      categoria: 'Papelería',
      stock: 3,
      stock_minimo: 5,
      costo: 9500,
      precio_estimado: 22000,
      notas: '120 hojas punteadas',
      actualizado_en: new Date().toISOString()
    },
    {
      id: 'P-DEMO-6',
      sku: 'AUD-BT-MINI',
      nombre: 'Audífonos Bluetooth compactos',
      categoria: 'Tecnología',
      stock: 6,
      stock_minimo: 2,
      costo: 42000,
      precio_estimado: 89000,
      notas: 'Estuche de carga USB-C',
      actualizado_en: new Date().toISOString()
    }
  ];

  // Canal para sincronizar cambios en vivo entre pestañas abiertas (Inventario <-> Escáner)
  const channel = ('BroadcastChannel' in global) ? new BroadcastChannel('inventario_sync_channel') : null;

  function notifyTabs(type) {
    if (channel) {
      try { channel.postMessage({ type, at: Date.now() }); } catch (_) {}
    }
  }

  function onExternalUpdate(cb) {
    if (channel) {
      channel.addEventListener('message', (e) => cb(e.data));
    }
    global.addEventListener('storage', (e) => {
      if ([PRODUCTS_KEY, SALES_KEY, CONFIG_KEY].includes(e.key)) {
        cb({ type: 'storage', key: e.key });
      }
    });
  }

  function getConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (raw) {
        return {
          scriptUrl: '',
          apiKey: '',
          sheetUrl: '',
          sheetName: '',
          currency: 'COP',
          ...JSON.parse(raw)
        };
      }
    } catch (_) {}
    return { scriptUrl: '', apiKey: '', sheetUrl: '', sheetName: '', currency: 'COP' };
  }

  function saveConfig(partial) {
    const next = { ...getConfig(), ...partial };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
    notifyTabs('config');
    return next;
  }

  function isRemoteConfigured() {
    const url = (getConfig().scriptUrl || '').trim();
    return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(url);
  }

  function ensureLocalSeed() {
    if (!localStorage.getItem(PRODUCTS_KEY)) {
      localStorage.setItem(PRODUCTS_KEY, JSON.stringify(DEFAULT_PRODUCTS));
    }
    if (!localStorage.getItem(SALES_KEY)) {
      localStorage.setItem(SALES_KEY, JSON.stringify([]));
    }
  }

  function getLocalProducts() {
    ensureLocalSeed();
    try {
      return JSON.parse(localStorage.getItem(PRODUCTS_KEY)) || [];
    } catch (_) {
      return [];
    }
  }

  function setLocalProducts(list) {
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(list));
    notifyTabs('products');
  }

  function getLocalSales() {
    ensureLocalSeed();
    try {
      return JSON.parse(localStorage.getItem(SALES_KEY)) || [];
    } catch (_) {
      return [];
    }
  }

  function setLocalSales(list) {
    localStorage.setItem(SALES_KEY, JSON.stringify(list));
    notifyTabs('sales');
  }

  // Formateo de moneda (por defecto COP - Colombia, sin decimales)
  function formatMoney(value) {
    const cfg = getConfig();
    const num = Number(value || 0);
    const currency = cfg.currency || 'COP';
    try {
      return new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency,
        minimumFractionDigits: currency === 'USD' || currency === 'EUR' ? 2 : 0,
        maximumFractionDigits: currency === 'USD' || currency === 'EUR' ? 2 : 0
      }).format(num);
    } catch (_) {
      return '$' + Math.round(num).toLocaleString('es-CO');
    }
  }

  function formatDate(iso) {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      return d.toLocaleString('es-CO', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return String(iso);
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function toast(message, type = 'info') {
    let wrap = document.getElementById('toast-container');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'toast-container';
      wrap.className = 'toast-container';
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  // Llamadas HTTP al Web App de Google Apps Script (sin preflight CORS)
  async function remoteGet(action) {
    const cfg = getConfig();
    const sep = cfg.scriptUrl.includes('?') ? '&' : '?';
    const keyPart = cfg.apiKey ? `&key=${encodeURIComponent(cfg.apiKey)}` : '';
    const url = `${cfg.scriptUrl}${sep}action=${encodeURIComponent(action)}${keyPart}&_t=${Date.now()}`;
    const res = await fetch(url, { method: 'GET' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Error en Google Sheets');
    if (data.sheetUrl || data.sheetName) {
      saveConfig({
        sheetUrl: data.sheetUrl || cfg.sheetUrl,
        sheetName: data.sheetName || cfg.sheetName
      });
    }
    return data;
  }

  async function remotePost(payload) {
    const cfg = getConfig();
    const body = JSON.stringify({ ...payload, key: cfg.apiKey || '' });
    // text/plain evita el preflight OPTIONS que Google Apps Script rechaza en navegadores
    const res = await fetch(cfg.scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Error al guardar en Google Sheets');
    return data;
  }

  // API unificada (Sheets o LocalStorage demo)
  const api = {
    async ping(customUrl, customKey) {
      const url = (customUrl || '').trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(url)) {
        throw new Error('La URL debe empezar por https://script.google.com/macros/s/ y terminar en /exec');
      }
      const sep = url.includes('?') ? '&' : '?';
      const keyPart = customKey ? `&key=${encodeURIComponent(customKey)}` : '';
      const res = await fetch(`${url}${sep}action=ping${keyPart}&_t=${Date.now()}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'No se pudo conectar');
      return data;
    },

    async syncAll() {
      if (isRemoteConfigured()) {
        const data = await remoteGet('syncAll');
        return {
          mode: 'sheets',
          products: data.products || [],
          sales: data.sales || [],
          sheetName: data.sheetName || '',
          sheetUrl: data.sheetUrl || ''
        };
      }
      return {
        mode: 'local',
        products: getLocalProducts(),
        sales: getLocalSales(),
        sheetName: '',
        sheetUrl: ''
      };
    },

    async addProduct(product) {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'addProduct', product });
        notifyTabs('products');
        return data.products;
      }
      const list = getLocalProducts();
      const sku = String(product.sku || '').trim();
      if (list.some((p) => p.sku.toLowerCase() === sku.toLowerCase())) {
        throw new Error('Ya existe un producto con el código ' + sku);
      }
      const item = {
        id: 'P-' + Date.now().toString(36).toUpperCase(),
        sku,
        nombre: String(product.nombre || '').trim(),
        categoria: String(product.categoria || 'General'),
        stock: Number(product.stock || 0),
        stock_minimo: Number(product.stock_minimo || 3),
        costo: Number(product.costo || 0),
        precio_estimado: Number(product.precio_estimado || 0),
        notas: String(product.notas || ''),
        actualizado_en: new Date().toISOString()
      };
      list.unshift(item);
      setLocalProducts(list);
      return list;
    },

    async updateProduct(product) {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'updateProduct', product });
        notifyTabs('products');
        return data.products;
      }
      const list = getLocalProducts();
      const idx = list.findIndex((p) => p.id === product.id || p.sku === product.originalSku);
      if (idx === -1) throw new Error('Producto no encontrado');
      const dupSku = list.find((p, i) => i !== idx && p.sku.toLowerCase() === String(product.sku).trim().toLowerCase());
      if (dupSku) throw new Error('Otro producto ya usa el código ' + product.sku);
      list[idx] = {
        ...list[idx],
        ...product,
        sku: String(product.sku).trim(),
        nombre: String(product.nombre).trim(),
        stock: Number(product.stock || 0),
        stock_minimo: Number(product.stock_minimo || 0),
        costo: Number(product.costo || 0),
        precio_estimado: Number(product.precio_estimado || 0),
        actualizado_en: new Date().toISOString()
      };
      delete list[idx].originalSku;
      setLocalProducts(list);
      return list;
    },

    async deleteProduct(id) {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'deleteProduct', id });
        notifyTabs('products');
        return data.products;
      }
      const list = getLocalProducts().filter((p) => p.id !== id && p.sku !== id);
      setLocalProducts(list);
      return list;
    },

    async adjustStock(id, delta) {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'adjustStock', id, delta });
        notifyTabs('products');
        return data.products;
      }
      const list = getLocalProducts();
      const p = list.find((x) => x.id === id || x.sku === id);
      if (!p) throw new Error('Producto no encontrado');
      p.stock = Math.max(0, Number(p.stock || 0) + Number(delta || 0));
      p.actualizado_en = new Date().toISOString();
      setLocalProducts(list);
      return list;
    },

    async recordSale(sale) {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'recordSale', sale });
        notifyTabs('sale');
        return {
          id_venta: data.id_venta,
          products: data.products,
          sales: data.sales
        };
      }
      const products = getLocalProducts();
      const sales = getLocalSales();
      const idVenta = 'V-' + Date.now().toString(36).toUpperCase();
      const fecha = new Date().toISOString();

      // Validar stock
      for (const it of sale.items) {
        const p = products.find((x) => x.id === it.id || x.sku === it.sku);
        if (!p) throw new Error(`Producto no encontrado: ${it.nombre || it.sku}`);
        if (p.stock < it.cantidad) {
          throw new Error(`Stock insuficiente para ${p.nombre} (disponible: ${p.stock}).`);
        }
      }

      const newSales = [];
      for (const it of sale.items) {
        const p = products.find((x) => x.id === it.id || x.sku === it.sku);
        p.stock = Math.max(0, p.stock - it.cantidad);
        p.actualizado_en = fecha;
        const est = Number(it.precio_estimado_unit || 0);
        const fin = Number(it.precio_final_unit ?? est);
        newSales.push({
          id_venta: idVenta,
          fecha,
          sku: p.sku,
          nombre_producto: p.nombre,
          cantidad: Number(it.cantidad),
          precio_estimado_unit: est,
          precio_final_unit: fin,
          rebaja_unit: est - fin,
          total_final: fin * Number(it.cantidad),
          metodo_pago: sale.metodo_pago || 'Efectivo',
          nota: it.nota || sale.nota || ''
        });
      }

      const mergedSales = [...newSales, ...sales];
      setLocalProducts(products);
      setLocalSales(mergedSales);
      return { id_venta: idVenta, products, sales: mergedSales };
    },

    async voidSale(idVenta) {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'voidSale', id_venta: idVenta });
        notifyTabs('sale');
        return { products: data.products, sales: data.sales };
      }
      const products = getLocalProducts();
      const sales = getLocalSales();
      const matched = sales.filter((s) => s.id_venta === idVenta);
      if (!matched.length) throw new Error('Venta no encontrada');
      for (const row of matched) {
        const p = products.find((x) => x.sku === row.sku);
        if (p) {
          p.stock += Number(row.cantidad || 0);
          p.actualizado_en = new Date().toISOString();
        }
      }
      const remaining = sales.filter((s) => s.id_venta !== idVenta);
      setLocalProducts(products);
      setLocalSales(remaining);
      return { products, sales: remaining };
    },

    async importProducts(productsList) {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'importProducts', products: productsList });
        notifyTabs('products');
        return data;
      }
      const list = getLocalProducts();
      let added = 0;
      let updated = 0;
      for (const p of productsList) {
        if (!p.sku || !p.nombre) continue;
        const idx = list.findIndex((x) => x.sku.toLowerCase() === String(p.sku).trim().toLowerCase());
        if (idx !== -1) {
          list[idx] = { ...list[idx], ...p, actualizado_en: new Date().toISOString() };
          updated++;
        } else {
          list.push({
            id: 'P-' + Date.now().toString(36).toUpperCase() + '-' + added,
            sku: String(p.sku).trim(),
            nombre: String(p.nombre).trim(),
            categoria: String(p.categoria || 'General'),
            stock: Number(p.stock || 0),
            stock_minimo: Number(p.stock_minimo || 3),
            costo: Number(p.costo || 0),
            precio_estimado: Number(p.precio_estimado || 0),
            notas: String(p.notas || ''),
            actualizado_en: new Date().toISOString()
          });
          added++;
        }
      }
      setLocalProducts(list);
      return { ok: true, added, updated, products: list };
    },

    async seedDemo() {
      if (isRemoteConfigured()) {
        const data = await remotePost({ action: 'seedDemo' });
        notifyTabs('products');
        return data.products;
      }
      setLocalProducts(DEFAULT_PRODUCTS.map((p) => ({ ...p })));
      return getLocalProducts();
    }
  };

  function generateSku(nombre = 'PROD') {
    const clean = nombre
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w.slice(0, 3))
      .join('-');
    const rand = Math.floor(100 + Math.random() * 900);
    return `${clean || 'SKU'}-${rand}`;
  }

  function updateSyncBadge(el, state, text) {
    if (!el) return;
    el.className = 'sync-chip ' + (state || '');
    el.innerHTML = `<span class="dot"></span><span>${escapeHtml(text)}</span>`;
  }

  global.InvApp = {
    getConfig,
    saveConfig,
    isRemoteConfigured,
    formatMoney,
    formatDate,
    escapeHtml,
    toast,
    api,
    generateSku,
    onExternalUpdate,
    updateSyncBadge
  };
})(window);
