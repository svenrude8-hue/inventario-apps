/**
 * Lógica de la App 1: Gestión de Inventario (Google Sheets / Modo Local)
 */
(function () {
  const { api, formatMoney, formatDate, escapeHtml, toast, getConfig, saveConfig, isRemoteConfigured, generateSku, onExternalUpdate, updateSyncBadge } = window.InvApp;

  const state = {
    mode: 'local',
    products: [],
    sales: [],
    tab: 'productos',
    sheetName: '',
    sheetUrl: '',
    busy: false
  };

  // Elementos
  const el = {
    syncChip: document.getElementById('btn-sync-status'),
    btnRefresh: document.getElementById('btn-refresh'),
    modeBanner: document.getElementById('mode-banner'),
    sheetSubtitle: document.getElementById('sheet-subtitle'),
    linkOpenSheet: document.getElementById('link-open-sheet'),
    kpiUnits: document.getElementById('kpi-units'),
    kpiSkus: document.getElementById('kpi-skus'),
    kpiValue: document.getElementById('kpi-value'),
    kpiCost: document.getElementById('kpi-cost'),
    kpiLow: document.getElementById('kpi-low'),
    kpiSales: document.getElementById('kpi-sales'),
    kpiDiscounts: document.getElementById('kpi-discounts'),
    salesCountBadge: document.getElementById('sales-count-badge'),
    searchProducts: document.getElementById('search-products'),
    filterCategory: document.getElementById('filter-category'),
    filterLow: document.getElementById('filter-low-stock'),
    filteredCount: document.getElementById('filtered-count'),
    productsTbody: document.getElementById('products-tbody'),
    productsEmpty: document.getElementById('products-empty'),
    searchSales: document.getElementById('search-sales'),
    salesTbody: document.getElementById('sales-tbody'),
    salesEmpty: document.getElementById('sales-empty'),
    viewProductos: document.getElementById('view-productos'),
    viewVentas: document.getElementById('view-ventas'),
    // Modal producto
    modalProduct: document.getElementById('modal-product'),
    modalProductTitle: document.getElementById('modal-product-title'),
    formProduct: document.getElementById('form-product'),
    prodId: document.getElementById('prod-id'),
    prodOriginalSku: document.getElementById('prod-original-sku'),
    prodNombre: document.getElementById('prod-nombre'),
    prodSku: document.getElementById('prod-sku'),
    prodCategoria: document.getElementById('prod-categoria'),
    prodStock: document.getElementById('prod-stock'),
    prodMin: document.getElementById('prod-min'),
    prodCosto: document.getElementById('prod-costo'),
    prodPrecio: document.getElementById('prod-precio'),
    prodNotas: document.getElementById('prod-notas'),
    prodMarginPreview: document.getElementById('prod-margin-preview'),
    categoryList: document.getElementById('category-list'),
    btnSaveProduct: document.getElementById('btn-save-product'),
    // Modal config
    modalConfig: document.getElementById('modal-config'),
    cfgUrl: document.getElementById('cfg-script-url'),
    cfgKey: document.getElementById('cfg-api-key'),
    cfgCurrency: document.getElementById('cfg-currency'),
    cfgTestResult: document.getElementById('cfg-test-result')
  };

  async function loadData(showToast = false) {
    updateSyncBadge(el.syncChip, 'loading', 'Sincronizando...');
    try {
      const data = await api.syncAll();
      state.mode = data.mode;
      state.products = data.products || [];
      state.sales = data.sales || [];
      state.sheetName = data.sheetName || getConfig().sheetName || '';
      state.sheetUrl = data.sheetUrl || getConfig().sheetUrl || '';
      renderStatus();
      renderKPIs();
      renderCategoryOptions();
      renderProducts();
      renderSales();
      if (showToast) {
        toast(state.mode === 'sheets' ? 'Sincronizado con Google Sheets' : 'Datos locales actualizados', 'success');
      }
    } catch (err) {
      updateSyncBadge(el.syncChip, 'error', 'Error de conexión');
      toast('No se pudo sincronizar: ' + err.message, 'error');
    }
  }

  function renderStatus() {
    if (state.mode === 'sheets') {
      updateSyncBadge(el.syncChip, 'connected', 'Google Sheets');
      el.modeBanner.style.display = 'none';
      el.sheetSubtitle.textContent = state.sheetName
        ? `Respaldado en tu hoja "${state.sheetName}".`
        : 'Respaldado en tiempo real en tu cuenta de Google Sheets.';
      if (state.sheetUrl) {
        el.linkOpenSheet.href = state.sheetUrl;
        el.linkOpenSheet.style.display = 'inline-flex';
      } else {
        el.linkOpenSheet.style.display = 'none';
      }
    } else {
      updateSyncBadge(el.syncChip, '', 'Modo local');
      el.modeBanner.style.display = 'flex';
      el.sheetSubtitle.textContent = 'Controla tus productos, existencias y precios de referencia en un solo lugar.';
      el.linkOpenSheet.style.display = 'none';
    }
  }

  function renderKPIs() {
    const totalUnits = state.products.reduce((s, p) => s + Number(p.stock || 0), 0);
    const totalEstValue = state.products.reduce((s, p) => s + Number(p.stock || 0) * Number(p.precio_estimado || 0), 0);
    const totalCostValue = state.products.reduce((s, p) => s + Number(p.stock || 0) * Number(p.costo || 0), 0);
    const lowCount = state.products.filter((p) => Number(p.stock || 0) <= Number(p.stock_minimo || 0)).length;

    const totalRevenue = state.sales.reduce((s, v) => s + Number(v.total_final || 0), 0);
    const totalRebajas = state.sales.reduce((s, v) => {
      const diff = Number(v.rebaja_unit || 0) * Number(v.cantidad || 1);
      return s + (diff > 0 ? diff : 0);
    }, 0);

    el.kpiUnits.textContent = totalUnits.toLocaleString('es-CO');
    el.kpiSkus.textContent = `${state.products.length} referencia${state.products.length === 1 ? '' : 's'} activa${state.products.length === 1 ? '' : 's'}`;
    el.kpiValue.textContent = formatMoney(totalEstValue);
    el.kpiCost.textContent = `Costo total: ${formatMoney(totalCostValue)}`;
    el.kpiLow.textContent = lowCount.toString();
    el.kpiSales.textContent = formatMoney(totalRevenue);
    el.kpiDiscounts.textContent = `Rebajas otorgadas: ${formatMoney(totalRebajas)}`;

    const uniqueSales = new Set(state.sales.map((s) => s.id_venta)).size;
    el.salesCountBadge.textContent = uniqueSales;
  }

  function renderCategoryOptions() {
    const current = el.filterCategory.value;
    const cats = [...new Set(state.products.map((p) => p.categoria || 'General'))].sort((a, b) => a.localeCompare(b, 'es'));
    el.filterCategory.innerHTML = `<option value="">Todas las categorías</option>` +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    el.filterCategory.value = cats.includes(current) ? current : '';
    el.categoryList.innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('');
  }

  function getFilteredProducts() {
    const q = el.searchProducts.value.trim().toLowerCase();
    const cat = el.filterCategory.value;
    const onlyLow = el.filterLow.checked;
    return state.products.filter((p) => {
      if (cat && (p.categoria || 'General') !== cat) return false;
      if (onlyLow && Number(p.stock || 0) > Number(p.stock_minimo || 0)) return false;
      if (!q) return true;
      return `${p.sku} ${p.nombre} ${p.categoria} ${p.notas}`.toLowerCase().includes(q);
    });
  }

  function renderProducts() {
    const list = getFilteredProducts();
    el.filteredCount.textContent = `${list.length} de ${state.products.length}`;

    if (!list.length) {
      el.productsTbody.innerHTML = '';
      el.productsEmpty.style.display = 'block';
      return;
    }
    el.productsEmpty.style.display = 'none';

    el.productsTbody.innerHTML = list.map((p) => {
      const stock = Number(p.stock || 0);
      const min = Number(p.stock_minimo || 0);
      let badge = `<span class="badge badge-ok">Disponible</span>`;
      if (stock <= 0) badge = `<span class="badge badge-danger">Agotado</span>`;
      else if (stock <= min) badge = `<span class="badge badge-warn">Stock bajo</span>`;

      const costo = Number(p.costo || 0);
      const precio = Number(p.precio_estimado || 0);
      const margen = (costo > 0 && precio > 0)
        ? Math.round(((precio - costo) / precio) * 100)
        : null;

      return `
        <tr>
          <td>
            <div class="mono" style="font-weight:600; font-size:0.84rem;">${escapeHtml(p.sku)}</div>
            <a href="ventas.html?tab=etiquetas&sku=${encodeURIComponent(p.sku)}" style="font-size:0.75rem; color:var(--primary); font-weight:600;">Ver QR / Barras →</a>
          </td>
          <td>
            <div class="prod-name">${escapeHtml(p.nombre)}</div>
            <div class="prod-meta">${escapeHtml(p.categoria || 'General')}${p.notas ? ' · ' + escapeHtml(p.notas) : ''}</div>
          </td>
          <td>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <div class="stepper">
                <button type="button" data-action="dec" data-id="${escapeHtml(p.id)}" title="Restar 1" aria-label="Restar 1">−</button>
                <span>${stock}</span>
                <button type="button" data-action="inc" data-id="${escapeHtml(p.id)}" title="Sumar 1" aria-label="Sumar 1">+</button>
              </div>
              ${badge}
            </div>
          </td>
          <td class="num tabular" style="color:var(--ink-muted);">${costo > 0 ? formatMoney(costo) : '—'}</td>
          <td class="num">
            <div class="tabular" style="font-weight:700;">${formatMoney(precio)}</div>
            ${margen !== null ? `<div style="font-size:0.74rem; color:${margen >= 0 ? 'var(--primary)' : 'var(--danger)'};">Margen ${margen}%</div>` : ''}
          </td>
          <td class="num">
            <div style="display:inline-flex; gap:4px;">
              <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${escapeHtml(p.id)}">Editar</button>
              <button type="button" class="btn btn-ghost btn-sm btn-icon" data-action="delete" data-id="${escapeHtml(p.id)}" title="Eliminar" aria-label="Eliminar producto" style="color:var(--danger);">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                  <path d="M10 11v6M14 11v6"/>
                </svg>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderSales() {
    const q = el.searchSales.value.trim().toLowerCase();
    const list = state.sales.filter((s) => {
      if (!q) return true;
      return `${s.id_venta} ${s.sku} ${s.nombre_producto} ${s.metodo_pago} ${s.nota}`.toLowerCase().includes(q);
    });

    if (!list.length) {
      el.salesTbody.innerHTML = '';
      el.salesEmpty.style.display = 'block';
      return;
    }
    el.salesEmpty.style.display = 'none';

    el.salesTbody.innerHTML = list.map((s) => {
      const rebajaTotal = Number(s.rebaja_unit || 0) * Number(s.cantidad || 1);
      let rebajaHtml = `<span style="color:var(--ink-subtle);">—</span>`;
      if (rebajaTotal > 0) {
        rebajaHtml = `<span class="badge badge-warn">-${formatMoney(rebajaTotal)}</span>`;
      } else if (rebajaTotal < 0) {
        rebajaHtml = `<span class="badge badge-ok">+${formatMoney(Math.abs(rebajaTotal))}</span>`;
      }

      return `
        <tr>
          <td>
            <div style="font-size:0.84rem; font-weight:600;">${escapeHtml(formatDate(s.fecha))}</div>
            <div class="mono" style="font-size:0.74rem; color:var(--ink-subtle);">${escapeHtml(s.id_venta)}</div>
          </td>
          <td>
            <div class="prod-name">${escapeHtml(s.nombre_producto)}</div>
            <div class="prod-meta mono">${escapeHtml(s.sku)}${s.nota ? ' · ' + escapeHtml(s.nota) : ''}</div>
          </td>
          <td class="num tabular" style="font-weight:600;">${Number(s.cantidad || 0)}</td>
          <td class="num tabular" style="color:var(--ink-muted);">${formatMoney(s.precio_estimado_unit)}</td>
          <td class="num tabular" style="font-weight:600;">${formatMoney(s.precio_final_unit)}</td>
          <td class="num">${rebajaHtml}</td>
          <td class="num tabular" style="font-weight:800;">${formatMoney(s.total_final)}</td>
          <td><span class="badge badge-neutral">${escapeHtml(s.metodo_pago || 'Efectivo')}</span></td>
          <td class="num">
            <button type="button" class="btn btn-danger btn-sm" data-void="${escapeHtml(s.id_venta)}" title="Anular esta venta y devolver unidades al stock">Anular</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  // Tabs
  function switchTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const active = btn.dataset.tab === name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    el.viewProductos.style.display = name === 'productos' ? 'block' : 'none';
    el.viewVentas.style.display = name === 'ventas' ? 'block' : 'none';
  }

  // Modales
  function openModal(id) {
    document.getElementById(id).classList.add('open');
  }
  function closeModal(id) {
    document.getElementById(id).classList.remove('open');
  }

  function openProductModal(product = null) {
    el.formProduct.reset();
    if (product) {
      el.modalProductTitle.textContent = 'Editar producto';
      el.prodId.value = product.id;
      el.prodOriginalSku.value = product.sku;
      el.prodNombre.value = product.nombre;
      el.prodSku.value = product.sku;
      el.prodCategoria.value = product.categoria || 'General';
      el.prodStock.value = product.stock;
      el.prodMin.value = product.stock_minimo;
      el.prodCosto.value = product.costo || 0;
      el.prodPrecio.value = product.precio_estimado || 0;
      el.prodNotas.value = product.notas || '';
    } else {
      el.modalProductTitle.textContent = 'Nuevo producto';
      el.prodId.value = '';
      el.prodOriginalSku.value = '';
      el.prodStock.value = 1;
      el.prodMin.value = 3;
      el.prodCosto.value = 0;
    }
    updateMarginPreview();
    openModal('modal-product');
    setTimeout(() => el.prodNombre.focus(), 60);
  }

  function updateMarginPreview() {
    const costo = Number(el.prodCosto.value || 0);
    const precio = Number(el.prodPrecio.value || 0);
    if (precio > 0 && costo > 0) {
      const diff = precio - costo;
      const pct = Math.round((diff / precio) * 100);
      el.prodMarginPreview.style.color = diff >= 0 ? 'var(--primary)' : 'var(--danger)';
      el.prodMarginPreview.textContent = `Ganancia estimada por unidad: ${formatMoney(diff)} (${pct}% sobre precio de venta)`;
    } else {
      el.prodMarginPreview.textContent = '';
    }
  }

  function openConfigModal() {
    const cfg = getConfig();
    el.cfgUrl.value = cfg.scriptUrl || '';
    el.cfgKey.value = cfg.apiKey || '';
    el.cfgCurrency.value = cfg.currency || 'COP';
    el.cfgTestResult.style.display = 'none';
    openModal('modal-config');
  }

  // Exportar CSV
  function exportCsv() {
    const headers = ['sku', 'nombre', 'categoria', 'stock', 'stock_minimo', 'costo', 'precio_estimado', 'notas'];
    const escapeCsv = (val) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [
      headers.join(','),
      ...state.products.map((p) => headers.map((h) => escapeCsv(p[h])).join(','))
    ];
    const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventario_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('CSV exportado para Google Sheets / Excel', 'success');
  }

  // Parseo simple de CSV
  function parseCsv(text) {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return [];
    const splitLine = (line) => {
      const out = [];
      let curr = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"' && line[i + 1] === '"') {
          curr += '"'; i++;
        } else if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          out.push(curr.trim()); curr = '';
        } else {
          curr += ch;
        }
      }
      out.push(curr.trim());
      return out;
    };
    const headers = splitLine(lines[0]).map((h) => h.toLowerCase().trim());
    return lines.slice(1).map((line) => {
      const vals = splitLine(line);
      const obj = {};
      headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
      return {
        sku: obj.sku || obj.codigo || obj.código || '',
        nombre: obj.nombre || obj.producto || '',
        categoria: obj.categoria || obj.categoría || 'General',
        stock: Number(obj.stock || obj.cantidad || 0),
        stock_minimo: Number(obj.stock_minimo || obj.minimo || 3),
        costo: Number(obj.costo || 0),
        precio_estimado: Number(obj.precio_estimado || obj.precio || 0),
        notas: obj.notas || ''
      };
    }).filter((p) => p.sku && p.nombre);
  }

  // Event listeners
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.remove('open');
    });
  });

  el.searchProducts.addEventListener('input', renderProducts);
  el.filterCategory.addEventListener('change', renderProducts);
  el.filterLow.addEventListener('change', renderProducts);
  el.searchSales.addEventListener('input', renderSales);

  el.btnRefresh.addEventListener('click', () => loadData(true));
  el.syncChip.addEventListener('click', openConfigModal);
  document.getElementById('btn-banner-connect').addEventListener('click', openConfigModal);
  document.getElementById('btn-open-config').addEventListener('click', openConfigModal);
  document.getElementById('btn-new-product').addEventListener('click', () => openProductModal());
  document.getElementById('btn-empty-new').addEventListener('click', () => openProductModal());
  document.getElementById('btn-export-csv').addEventListener('click', exportCsv);

  document.getElementById('btn-empty-seed').addEventListener('click', async () => {
    try {
      state.products = await api.seedDemo();
      renderKPIs();
      renderCategoryOptions();
      renderProducts();
      toast('Productos de ejemplo cargados', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('btn-gen-sku').addEventListener('click', () => {
    el.prodSku.value = generateSku(el.prodNombre.value || 'PROD');
  });

  el.prodCosto.addEventListener('input', updateMarginPreview);
  el.prodPrecio.addEventListener('input', updateMarginPreview);

  el.formProduct.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.busy) return;
    state.busy = true;
    el.btnSaveProduct.disabled = true;
    el.btnSaveProduct.textContent = 'Guardando...';

    const payload = {
      id: el.prodId.value || undefined,
      originalSku: el.prodOriginalSku.value || undefined,
      nombre: el.prodNombre.value.trim(),
      sku: el.prodSku.value.trim().toUpperCase(),
      categoria: el.prodCategoria.value.trim() || 'General',
      stock: Number(el.prodStock.value || 0),
      stock_minimo: Number(el.prodMin.value || 0),
      costo: Number(el.prodCosto.value || 0),
      precio_estimado: Number(el.prodPrecio.value || 0),
      notas: el.prodNotas.value.trim()
    };

    try {
      if (payload.id) {
        state.products = await api.updateProduct(payload);
        toast('Producto actualizado', 'success');
      } else {
        state.products = await api.addProduct(payload);
        toast('Producto agregado al inventario', 'success');
      }
      closeModal('modal-product');
      renderKPIs();
      renderCategoryOptions();
      renderProducts();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      state.busy = false;
      el.btnSaveProduct.disabled = false;
      el.btnSaveProduct.textContent = 'Guardar producto';
    }
  });

  // Acciones de tabla de productos
  el.productsTbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const product = state.products.find((p) => p.id === id);
    if (!product) return;

    if (action === 'edit') {
      openProductModal(product);
      return;
    }
    if (action === 'delete') {
      if (!confirm(`¿Eliminar "${product.nombre}" (${product.sku}) del inventario?`)) return;
      try {
        state.products = await api.deleteProduct(id);
        renderKPIs();
        renderCategoryOptions();
        renderProducts();
        toast('Producto eliminado', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (action === 'inc' || action === 'dec') {
      const delta = action === 'inc' ? 1 : -1;
      if (delta < 0 && product.stock <= 0) return;
      try {
        btn.disabled = true;
        state.products = await api.adjustStock(id, delta);
        renderKPIs();
        renderProducts();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    }
  });

  // Anular venta
  el.salesTbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-void]');
    if (!btn) return;
    const idVenta = btn.dataset.void;
    if (!confirm(`¿Anular la venta ${idVenta}? Las unidades volverán a sumarse al inventario.`)) return;
    try {
      const res = await api.voidSale(idVenta);
      state.products = res.products;
      state.sales = res.sales;
      renderKPIs();
      renderProducts();
      renderSales();
      toast('Venta anulada y stock restaurado', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Importar CSV
  document.getElementById('input-import-csv').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (!parsed.length) {
        toast('No se encontraron filas válidas (requiere columnas sku y nombre).', 'warn');
        return;
      }
      const res = await api.importProducts(parsed);
      state.products = res.products || state.products;
      renderKPIs();
      renderCategoryOptions();
      renderProducts();
      toast(`Importación lista: ${res.added} creados, ${res.updated} actualizados.`, 'success');
    } catch (err) {
      toast('Error importando CSV: ' + err.message, 'error');
    } finally {
      e.target.value = '';
    }
  });

  // Guardar configuración Sheets
  document.getElementById('btn-save-config').addEventListener('click', async () => {
    const url = el.cfgUrl.value.trim();
    const key = el.cfgKey.value.trim();
    const currency = el.cfgCurrency.value;
    saveConfig({ currency });

    if (!url) {
      saveConfig({ scriptUrl: '', apiKey: '', sheetName: '', sheetUrl: '' });
      closeModal('modal-config');
      loadData(false);
      toast('Moneda guardada en modo local', 'info');
      return;
    }

    el.cfgTestResult.style.display = 'flex';
    el.cfgTestResult.className = 'notice-banner';
    el.cfgTestResult.textContent = 'Probando conexión con Google Sheets...';

    try {
      const res = await api.ping(url, key);
      saveConfig({
        scriptUrl: url,
        apiKey: key,
        sheetName: res.sheetName || '',
        sheetUrl: res.sheetUrl || ''
      });
      el.cfgTestResult.className = 'notice-banner ok';
      el.cfgTestResult.textContent = `Conectado correctamente a "${res.sheetName || 'tu hoja'}".`;
      toast('Conectado a Google Sheets', 'success');
      await loadData(false);
      setTimeout(() => closeModal('modal-config'), 700);
    } catch (err) {
      el.cfgTestResult.className = 'notice-banner';
      el.cfgTestResult.textContent = 'Error: ' + err.message;
    }
  });

  document.getElementById('btn-disconnect-sheets').addEventListener('click', () => {
    saveConfig({ scriptUrl: '', apiKey: '', sheetName: '', sheetUrl: '' });
    closeModal('modal-config');
    loadData(false);
    toast('Cambiado a modo local', 'info');
  });

  // Copiar Codigo.gs
  document.getElementById('btn-copy-gs').addEventListener('click', async () => {
    try {
      const res = await fetch('backend/Codigo.gs');
      if (!res.ok) throw new Error('Abre el archivo backend/Codigo.gs directamente.');
      const code = await res.text();
      await navigator.clipboard.writeText(code);
      toast('Código Codigo.gs copiado al portapapeles', 'success');
    } catch (err) {
      toast(err.message, 'warn');
    }
  });

  // Escuchar cambios realizados en la App de Escáner (misma ventana/navegador)
  onExternalUpdate(() => {
    if (!isRemoteConfigured()) {
      loadData(false);
    }
  });

  // Inicializar
  loadData(false);
})();
