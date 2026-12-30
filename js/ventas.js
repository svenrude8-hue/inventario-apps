/**
 * Lógica de la App 2: Escáner POS (QR/Barras con cámara), rebajas y generador de etiquetas
 */
(function () {
  const { api, formatMoney, formatDate, escapeHtml, toast, getConfig, saveConfig, isRemoteConfigured, onExternalUpdate, updateSyncBadge } = window.InvApp;

  const state = {
    mode: 'local',
    tab: 'escaner',
    products: [],
    sales: [],
    cart: [], // { id, sku, nombre, stock, cantidad, precio_estimado_unit, precio_final_unit }
    codeType: 'qr', // 'qr' | 'barcode'
    selectedSkus: new Set(),
    scanner: null,
    cameraOn: false,
    lastScan: { code: '', at: 0 },
    busy: false
  };

  const el = {
    syncChip: document.getElementById('btn-sync-status'),
    modeBanner: document.getElementById('mode-banner'),
    // Views
    viewEscaner: document.getElementById('view-escaner'),
    viewEtiquetas: document.getElementById('view-etiquetas'),
    viewHistorial: document.getElementById('view-historial'),
    // Scanner
    btnToggleCamera: document.getElementById('btn-toggle-camera'),
    cameraBtnText: document.getElementById('camera-btn-text'),
    scannerPlaceholder: document.getElementById('scanner-placeholder'),
    scannerFeedback: document.getElementById('scanner-feedback'),
    formManualSku: document.getElementById('form-manual-sku'),
    inputManualSku: document.getElementById('input-manual-sku'),
    posSearch: document.getElementById('pos-search'),
    posProdCount: document.getElementById('pos-prod-count'),
    quickList: document.getElementById('quick-products-list'),
    // Cart
    cartContainer: document.getElementById('cart-items-container'),
    cartEmpty: document.getElementById('cart-empty'),
    cartCheckout: document.getElementById('cart-checkout-area'),
    btnClearCart: document.getElementById('btn-clear-cart'),
    salePayment: document.getElementById('sale-payment'),
    saleNote: document.getElementById('sale-note'),
    summaryEstimated: document.getElementById('summary-estimated'),
    summaryRebajaRow: document.getElementById('summary-rebaja-row'),
    summaryRebaja: document.getElementById('summary-rebaja'),
    summaryFinal: document.getElementById('summary-final'),
    btnConfirmSale: document.getElementById('btn-confirm-sale'),
    // Labels
    labelCopies: document.getElementById('label-copies'),
    optShowName: document.getElementById('opt-show-name'),
    optShowPrice: document.getElementById('opt-show-price'),
    labelChecks: document.getElementById('label-product-checks'),
    labelGrid: document.getElementById('label-grid'),
    labelsEmpty: document.getElementById('labels-preview-empty'),
    // History
    historyTbody: document.getElementById('history-tbody'),
    historyEmpty: document.getElementById('history-empty'),
    // Modals
    modalReceipt: document.getElementById('modal-receipt'),
    receiptBody: document.getElementById('receipt-body'),
    modalConfig: document.getElementById('modal-config'),
    cfgUrl: document.getElementById('cfg-script-url'),
    cfgKey: document.getElementById('cfg-api-key'),
    cfgCurrency: document.getElementById('cfg-currency'),
    cfgTestResult: document.getElementById('cfg-test-result')
  };

  // Sonido sutil al escanear (Web Audio API)
  function playBeep(success = true) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = success ? 880 : 280;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => { osc.stop(); ctx.close(); }, success ? 110 : 220);
    } catch (_) {}
  }

  async function loadData(showToast = false) {
    updateSyncBadge(el.syncChip, 'loading', 'Sincronizando...');
    try {
      const data = await api.syncAll();
      state.mode = data.mode;
      state.products = data.products || [];
      state.sales = data.sales || [];

      // Si no hay selección previa de etiquetas, seleccionar todos
      if (state.selectedSkus.size === 0 && !getUrlParam('sku')) {
        state.products.slice(0, 6).forEach((p) => state.selectedSkus.add(p.sku));
      }

      // Actualizar stock disponible en items del carrito
      state.cart = state.cart.map((item) => {
        const fresh = state.products.find((p) => p.sku === item.sku);
        if (!fresh) return item;
        return {
          ...item,
          nombre: fresh.nombre,
          stock: fresh.stock,
          cantidad: Math.min(item.cantidad, Math.max(1, fresh.stock))
        };
      });

      renderStatus();
      renderQuickProducts();
      renderCart();
      renderLabelChecks();
      renderLabels();
      renderHistory();
      if (showToast) {
        toast('Inventario actualizado', 'success');
      }
    } catch (err) {
      updateSyncBadge(el.syncChip, 'error', 'Error conexión');
      toast('Error al sincronizar: ' + err.message, 'error');
    }
  }

  function renderStatus() {
    if (state.mode === 'sheets') {
      updateSyncBadge(el.syncChip, 'connected', 'Google Sheets');
      el.modeBanner.style.display = 'none';
    } else {
      updateSyncBadge(el.syncChip, '', 'Modo local');
      el.modeBanner.style.display = 'flex';
    }
  }

  function getUrlParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function switchTab(name) {
    state.tab = name;
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === name);
    });
    el.viewEscaner.style.display = name === 'escaner' ? 'block' : 'none';
    el.viewEtiquetas.style.display = name === 'etiquetas' ? 'block' : 'none';
    el.viewHistorial.style.display = name === 'historial' ? 'block' : 'none';

    if (name !== 'escaner' && state.cameraOn) {
      stopCamera();
    }
    if (name === 'etiquetas') {
      renderLabelChecks();
      renderLabels();
    }
  }

  // ===== ESCÁNER DE CÁMARA =====
  async function startCamera() {
    if (typeof Html5Qrcode === 'undefined') {
      toast('No se cargó el módulo de cámara. Usa búsqueda manual o verifica tu conexión.', 'error');
      return;
    }
    try {
      el.scannerPlaceholder.style.display = 'none';
      el.scannerFeedback.textContent = 'Solicitando permiso de cámara...';
      if (!state.scanner) {
        state.scanner = new Html5Qrcode('qr-reader', {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E
          ],
          verbose: false
        });
      }
      await state.scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 180 }, aspectRatio: 1.33 },
        (decodedText) => handleScannedCode(decodedText),
        () => {}
      );
      state.cameraOn = true;
      el.cameraBtnText.textContent = 'Apagar cámara';
      el.btnToggleCamera.className = 'btn btn-danger btn-sm';
      el.scannerFeedback.textContent = 'Cámara activa: apunta al código QR o de barras.';
    } catch (err) {
      state.cameraOn = false;
      el.scannerPlaceholder.style.display = 'block';
      el.scannerFeedback.textContent = 'No se pudo iniciar la cámara (requiere permiso y HTTPS en el teléfono). Puedes buscar o escribir el código manualmente.';
      toast('Permiso de cámara no disponible', 'warn');
    }
  }

  async function stopCamera() {
    try {
      if (state.scanner && state.cameraOn) {
        await state.scanner.stop();
      }
    } catch (_) {}
    state.cameraOn = false;
    el.scannerPlaceholder.style.display = 'block';
    el.cameraBtnText.textContent = 'Encender cámara';
    el.btnToggleCamera.className = 'btn btn-primary btn-sm';
    el.scannerFeedback.textContent = '';
  }

  function handleScannedCode(rawCode) {
    const code = String(rawCode || '').trim();
    if (!code) return;
    const now = Date.now();
    if (state.lastScan.code === code && now - state.lastScan.at < 1500) {
      return; // Evita lecturas duplicadas instantáneas
    }
    state.lastScan = { code, at: now };

    const product = state.products.find(
      (p) => p.sku.toLowerCase() === code.toLowerCase() || p.id.toLowerCase() === code.toLowerCase()
    );
    if (!product) {
      playBeep(false);
      el.scannerFeedback.innerHTML = `<span style="color:var(--danger); font-weight:600;">Código no encontrado: ${escapeHtml(code)}</span>`;
      toast(`No existe producto con código ${code}`, 'warn');
      return;
    }

    const ok = addToCart(product);
    playBeep(ok);
    if (ok) {
      el.scannerFeedback.innerHTML = `<span style="color:var(--primary); font-weight:600;">✓ Escaneado: ${escapeHtml(product.nombre)}</span>`;
    }
  }

  // ===== CARRITO Y REBAJAS =====
  function addToCart(product) {
    const stock = Number(product.stock || 0);
    if (stock <= 0) {
      toast(`${product.nombre} está agotado`, 'warn');
      return false;
    }
    const existing = state.cart.find((it) => it.sku === product.sku);
    if (existing) {
      if (existing.cantidad >= stock) {
        toast(`Solo hay ${stock} unidad(es) disponible(s) de ${product.nombre}`, 'warn');
        return false;
      }
      existing.cantidad += 1;
    } else {
      const est = Number(product.precio_estimado || 0);
      state.cart.push({
        id: product.id,
        sku: product.sku,
        nombre: product.nombre,
        stock,
        cantidad: 1,
        precio_estimado_unit: est,
        precio_final_unit: est
      });
    }
    renderCart();
    toast(`Agregado: ${product.nombre}`, 'success');
    return true;
  }

  function renderQuickProducts() {
    const q = el.posSearch.value.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (!q) return true;
      return `${p.sku} ${p.nombre} ${p.categoria}`.toLowerCase().includes(q);
    });
    el.posProdCount.textContent = `${list.length} producto${list.length === 1 ? '' : 's'}`;

    if (!list.length) {
      el.quickList.innerHTML = `<div style="text-align:center; padding:18px; color:var(--ink-muted); font-size:0.86rem;">Sin coincidencias.</div>`;
      return;
    }

    el.quickList.innerHTML = list.map((p) => {
      const stock = Number(p.stock || 0);
      const disabled = stock <= 0 ? 'disabled' : '';
      return `
        <button type="button" class="quick-prod-row" data-add-sku="${escapeHtml(p.sku)}" ${disabled}>
          <div style="min-width:0;">
            <div style="font-weight:600; font-size:0.9rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(p.nombre)}</div>
            <div class="mono" style="font-size:0.74rem; color:var(--ink-muted);">${escapeHtml(p.sku)} · Stock: <strong>${stock}</strong></div>
          </div>
          <div style="text-align:right; flex-shrink:0;">
            <div class="tabular" style="font-weight:700; color:var(--primary);">${formatMoney(p.precio_estimado)}</div>
            <div style="font-size:0.7rem; color:var(--ink-subtle);">${stock > 0 ? 'Estimado' : 'Agotado'}</div>
          </div>
        </button>
      `;
    }).join('');
  }

  function renderCart() {
    const hasItems = state.cart.length > 0;
    el.cartEmpty.style.display = hasItems ? 'none' : 'block';
    el.cartCheckout.style.display = hasItems ? 'block' : 'none';
    el.btnClearCart.style.display = hasItems ? 'inline-flex' : 'none';

    if (!hasItems) {
      el.cartContainer.innerHTML = '';
      return;
    }

    el.cartContainer.innerHTML = state.cart.map((it, idx) => {
      const est = Number(it.precio_estimado_unit || 0);
      const fin = Number(it.precio_final_unit ?? est);
      const diff = est - fin;
      const pct = est > 0 ? Math.round((diff / est) * 100) : 0;
      const subtotal = fin * it.cantidad;

      let diffTag = '';
      if (diff > 0) {
        diffTag = `<span class="badge badge-warn">Rebaja ${pct}% (-${formatMoney(diff * it.cantidad)})</span>`;
      } else if (diff < 0) {
        diffTag = `<span class="badge badge-ok">+${formatMoney(Math.abs(diff) * it.cantidad)}</span>`;
      }

      return `
        <div class="cart-item" data-cart-idx="${idx}">
          <div class="cart-item-top">
            <div style="min-width:0;">
              <div style="font-weight:700; font-size:0.93rem;">${escapeHtml(it.nombre)}</div>
              <div class="mono" style="font-size:0.74rem; color:var(--ink-muted);">
                ${escapeHtml(it.sku)} · Stock disp: ${it.stock}
              </div>
              <div style="font-size:0.78rem; color:var(--ink-muted); margin-top:2px;">
                Estimado: <span class="tabular" style="${diff > 0 ? 'text-decoration:line-through;' : ''}">${formatMoney(est)}</span>
                ${diffTag}
              </div>
            </div>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-cart-action="remove" title="Quitar" style="color:var(--danger);">✕</button>
          </div>

          <div class="cart-price-row">
            <div class="stepper">
              <button type="button" data-cart-action="dec" aria-label="Menos">−</button>
              <span>${it.cantidad}</span>
              <button type="button" data-cart-action="inc" aria-label="Más">+</button>
            </div>

            <div>
              <label style="display:block; font-size:0.68rem; font-weight:700; color:var(--ink-muted); text-transform:uppercase; margin-bottom:2px;">Precio final unit.</label>
              <input type="number" class="input tabular" min="0" step="any" data-cart-price value="${fin}" style="padding:6px 9px; font-weight:700;" />
            </div>

            <div style="text-align:right; min-width:86px;">
              <div style="font-size:0.68rem; color:var(--ink-muted); text-transform:uppercase; font-weight:700;">Subtotal</div>
              <div class="tabular" style="font-weight:800; font-size:0.98rem;" data-cart-subtotal>${formatMoney(subtotal)}</div>
            </div>
          </div>

          <div class="rebaja-chips">
            <button type="button" class="chip-btn ${diff === 0 ? 'active' : ''}" data-disc="0">Estimado</button>
            <button type="button" class="chip-btn ${pct === 5 ? 'active' : ''}" data-disc="5">-5%</button>
            <button type="button" class="chip-btn ${pct === 10 ? 'active' : ''}" data-disc="10">-10%</button>
            <button type="button" class="chip-btn ${pct === 15 ? 'active' : ''}" data-disc="15">-15%</button>
            <button type="button" class="chip-btn ${pct === 20 ? 'active' : ''}" data-disc="20">-20%</button>
          </div>
        </div>
      `;
    }).join('');

    updateCartSummary();
  }

  function updateCartSummary() {
    const totalEst = state.cart.reduce((s, it) => s + Number(it.precio_estimado_unit || 0) * it.cantidad, 0);
    const totalFin = state.cart.reduce((s, it) => s + Number(it.precio_final_unit ?? it.precio_estimado_unit) * it.cantidad, 0);
    const rebaja = totalEst - totalFin;

    el.summaryEstimated.textContent = formatMoney(totalEst);
    el.summaryFinal.textContent = formatMoney(totalFin);
    if (rebaja > 0) {
      el.summaryRebajaRow.style.display = 'flex';
      el.summaryRebaja.textContent = `-${formatMoney(rebaja)}`;
    } else if (rebaja < 0) {
      el.summaryRebajaRow.style.display = 'flex';
      el.summaryRebaja.textContent = `+${formatMoney(Math.abs(rebaja))}`;
    } else {
      el.summaryRebajaRow.style.display = 'none';
    }
  }

  async function confirmSale() {
    if (!state.cart.length || state.busy) return;
    state.busy = true;
    el.btnConfirmSale.disabled = true;
    el.btnConfirmSale.textContent = 'Descontando del inventario...';

    const itemsSnapshot = state.cart.map((it) => ({ ...it }));
    const totalEst = itemsSnapshot.reduce((s, it) => s + it.precio_estimado_unit * it.cantidad, 0);
    const totalFin = itemsSnapshot.reduce((s, it) => s + it.precio_final_unit * it.cantidad, 0);
    const metodo = el.salePayment.value;
    const nota = el.saleNote.value.trim();

    try {
      const res = await api.recordSale({
        metodo_pago: metodo,
        nota,
        items: itemsSnapshot.map((it) => ({
          id: it.id,
          sku: it.sku,
          nombre: it.nombre,
          cantidad: it.cantidad,
          precio_estimado_unit: it.precio_estimado_unit,
          precio_final_unit: it.precio_final_unit,
          nota
        }))
      });

      state.products = res.products || state.products;
      state.sales = res.sales || state.sales;
      state.cart = [];
      el.saleNote.value = '';
      renderQuickProducts();
      renderCart();
      renderHistory();

      // Mostrar comprobante
      const rebaja = totalEst - totalFin;
      el.receiptBody.innerHTML = `
        <div style="text-align:center; margin-bottom:14px;">
          <div style="width:48px; height:48px; border-radius:50%; background:var(--primary-soft); color:var(--primary); display:grid; place-items:center; margin:0 auto 10px;">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <div style="font-size:1.45rem; font-weight:800; color:var(--primary);" class="tabular">${formatMoney(totalFin)}</div>
          <div style="font-size:0.8rem; color:var(--ink-muted);" class="mono">${escapeHtml(res.id_venta || '')} · ${escapeHtml(metodo)}</div>
        </div>
        <div style="border-top:1px solid var(--border); border-bottom:1px solid var(--border); padding:10px 0; display:grid; gap:8px;">
          ${itemsSnapshot.map((it) => `
            <div style="display:flex; justify-content:space-between; font-size:0.86rem;">
              <div>
                <strong>${it.cantidad}×</strong> ${escapeHtml(it.nombre)}
                ${it.precio_final_unit < it.precio_estimado_unit ? `<div style="font-size:0.74rem; color:var(--accent);">Rebajado desde ${formatMoney(it.precio_estimado_unit)}</div>` : ''}
              </div>
              <span class="tabular" style="font-weight:700;">${formatMoney(it.precio_final_unit * it.cantidad)}</span>
            </div>
          `).join('')}
        </div>
        ${rebaja > 0 ? `<div style="display:flex; justify-content:space-between; margin-top:10px; font-size:0.85rem; color:var(--accent); font-weight:600;"><span>Rebaja total otorgada</span><span class="tabular">-${formatMoney(rebaja)}</span></div>` : ''}
        <div style="margin-top:10px; font-size:0.8rem; color:var(--ink-muted); text-align:center;">
          El stock se descontó automáticamente${state.mode === 'sheets' ? ' en tu Google Sheet' : ' del inventario local'}.
        </div>
      `;
      el.modalReceipt.classList.add('open');
      toast('Venta registrada y stock descontado', 'success');
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    } finally {
      state.busy = false;
      el.btnConfirmSale.disabled = false;
      el.btnConfirmSale.textContent = 'Confirmar venta y descontar stock';
    }
  }

  // ===== GENERADOR DE QR Y CÓDIGOS DE BARRAS =====
  function renderLabelChecks() {
    el.labelChecks.innerHTML = state.products.map((p) => {
      const checked = state.selectedSkus.has(p.sku) ? 'checked' : '';
      return `
        <label style="display:flex; align-items:center; gap:8px; padding:7px 9px; border:1px solid var(--border); border-radius:8px; cursor:pointer; font-size:0.83rem; background:var(--surface-alt);">
          <input type="checkbox" data-label-sku="${escapeHtml(p.sku)}" ${checked} />
          <div style="min-width:0; flex:1;">
            <div style="font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(p.nombre)}</div>
            <div class="mono" style="font-size:0.72rem; color:var(--ink-muted);">${escapeHtml(p.sku)}</div>
          </div>
        </label>
      `;
    }).join('');
  }

  function renderLabels() {
    const selected = state.products.filter((p) => state.selectedSkus.has(p.sku));
    const copies = Math.max(1, Math.min(24, Number(el.labelCopies.value || 1)));
    const showName = el.optShowName.checked;
    const showPrice = el.optShowPrice.checked;

    if (!selected.length) {
      el.labelGrid.innerHTML = '';
      el.labelsEmpty.style.display = 'block';
      return;
    }
    el.labelsEmpty.style.display = 'none';
    el.labelGrid.innerHTML = '';

    selected.forEach((p, pIdx) => {
      for (let c = 0; c < copies; c++) {
        const card = document.createElement('div');
        card.className = 'sticker-card';
        const codeId = `sticker-code-${pIdx}-${c}`;

        card.innerHTML = `
          ${showName ? `<div class="sticker-name">${escapeHtml(p.nombre)}</div>` : ''}
          <div class="sticker-code-wrap" id="${codeId}"></div>
          <div class="sticker-sku">${escapeHtml(p.sku)}</div>
          ${showPrice ? `<div class="sticker-price"><small>Precio estimado</small>${escapeHtml(formatMoney(p.precio_estimado))}</div>` : ''}
          <div class="sticker-actions" style="margin-top:4px;">
            <button type="button" class="btn btn-secondary btn-sm" data-download-card="${codeId}" data-dl-sku="${escapeHtml(p.sku)}" data-dl-name="${escapeHtml(p.nombre)}" data-dl-price="${escapeHtml(formatMoney(p.precio_estimado))}" style="font-size:0.72rem; padding:4px 8px;">Descargar PNG</button>
          </div>
        `;
        el.labelGrid.appendChild(card);

        const target = card.querySelector(`#${codeId}`);
        if (state.codeType === 'qr') {
          if (typeof QRCode !== 'undefined') {
            new QRCode(target, {
              text: p.sku,
              width: 116,
              height: 116,
              colorDark: '#111111',
              colorLight: '#ffffff',
              correctLevel: QRCode.CorrectLevel.M
            });
          } else {
            target.innerHTML = `<div class="mono" style="font-size:0.75rem; padding:24px 8px; border:1px solid #ccc;">QR: ${escapeHtml(p.sku)}</div>`;
          }
        } else {
          if (typeof JsBarcode !== 'undefined') {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            target.appendChild(svg);
            try {
              JsBarcode(svg, p.sku, {
                format: 'CODE128',
                lineColor: '#111111',
                width: 1.7,
                height: 54,
                displayValue: false,
                margin: 4
              });
            } catch (_) {
              target.innerHTML = `<span style="font-size:0.74rem; color:var(--danger);">Código no compatible</span>`;
            }
          } else {
            target.innerHTML = `<div class="mono" style="font-size:0.75rem; padding:16px 8px; border:1px solid #ccc;">|||| ${escapeHtml(p.sku)} ||||</div>`;
          }
        }
      }
    });
  }

  // Exportar etiqueta individual a PNG
  function downloadLabelPng(containerId, sku, name, priceText) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const canvas = document.createElement('canvas');
    const W = 420;
    const H = state.codeType === 'qr' ? 460 : 310;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#CFCBC0';
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, W - 20, H - 20);
    ctx.setLineDash([]);

    const finish = (imgEl) => {
      ctx.fillStyle = '#111111';
      ctx.textAlign = 'center';
      let y = 46;
      if (el.optShowName.checked) {
        ctx.font = '700 22px system-ui, sans-serif';
        ctx.fillText(name.slice(0, 28), W / 2, y);
        y += 22;
      }

      if (state.codeType === 'qr') {
        const size = 250;
        ctx.drawImage(imgEl, (W - size) / 2, y + 6, size, size);
        y += size + 36;
      } else {
        const bw = 340;
        const bh = 120;
        ctx.drawImage(imgEl, (W - bw) / 2, y + 10, bw, bh);
        y += bh + 38;
      }

      ctx.font = '600 20px monospace';
      ctx.fillText(sku, W / 2, y);
      y += 30;
      if (el.optShowPrice.checked) {
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.fillStyle = '#666666';
        ctx.fillText('PRECIO ESTIMADO', W / 2, y);
        ctx.font = '800 26px monospace';
        ctx.fillStyle = '#111111';
        ctx.fillText(priceText, W / 2, y + 30);
      }

      const a = document.createElement('a');
      a.download = `etiqueta_${sku}_${state.codeType}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast(`Etiqueta ${sku} descargada`, 'success');
    };

    const qrCanvas = container.querySelector('canvas');
    const qrImg = container.querySelector('img');
    const svg = container.querySelector('svg');

    if (qrCanvas) {
      finish(qrCanvas);
    } else if (qrImg && qrImg.complete) {
      finish(qrImg);
    } else if (svg) {
      const svgData = new XMLSerializer().serializeToString(svg);
      const img = new Image();
      img.onload = () => finish(img);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgData);
    } else {
      toast('No se pudo generar la imagen PNG', 'error');
    }
  }

  // ===== HISTORIAL =====
  function renderHistory() {
    if (!state.sales.length) {
      el.historyTbody.innerHTML = '';
      el.historyEmpty.style.display = 'block';
      return;
    }
    el.historyEmpty.style.display = 'none';
    el.historyTbody.innerHTML = state.sales.map((s) => {
      const rebajaTotal = Number(s.rebaja_unit || 0) * Number(s.cantidad || 1);
      return `
        <tr>
          <td>
            <div style="font-size:0.84rem; font-weight:600;">${escapeHtml(formatDate(s.fecha))}</div>
            <div class="mono" style="font-size:0.72rem; color:var(--ink-subtle);">${escapeHtml(s.id_venta)}</div>
          </td>
          <td>
            <div class="prod-name">${escapeHtml(s.nombre_producto)}</div>
            <div class="prod-meta mono">${escapeHtml(s.sku)}${s.nota ? ' · ' + escapeHtml(s.nota) : ''}</div>
          </td>
          <td class="num tabular">${Number(s.cantidad || 0)}</td>
          <td class="num tabular" style="color:var(--ink-muted);">${formatMoney(s.precio_estimado_unit)}</td>
          <td class="num tabular" style="font-weight:700;">${formatMoney(s.total_final)}</td>
          <td class="num">${rebajaTotal > 0 ? `<span class="badge badge-warn">-${formatMoney(rebajaTotal)}</span>` : '—'}</td>
          <td><span class="badge badge-neutral">${escapeHtml(s.metodo_pago || 'Efectivo')}</span></td>
          <td class="num">
            <button type="button" class="btn btn-danger btn-sm" data-void="${escapeHtml(s.id_venta)}">Anular</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  // ===== EVENTOS =====
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.remove('open'));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.remove('open');
    });
  });

  el.btnToggleCamera.addEventListener('click', () => {
    if (state.cameraOn) stopCamera();
    else startCamera();
  });

  el.formManualSku.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = el.inputManualSku.value.trim();
    if (!code) return;
    const p = state.products.find((x) =>
      x.sku.toLowerCase() === code.toLowerCase() ||
      x.nombre.toLowerCase() === code.toLowerCase()
    );
    if (!p) {
      toast(`Código "${code}" no encontrado en el inventario`, 'warn');
      return;
    }
    addToCart(p);
    el.inputManualSku.value = '';
    el.inputManualSku.focus();
  });

  el.posSearch.addEventListener('input', renderQuickProducts);
  el.quickList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-add-sku]');
    if (!btn) return;
    const p = state.products.find((x) => x.sku === btn.dataset.addSku);
    if (p) addToCart(p);
  });

  // Eventos dentro del carrito
  el.cartContainer.addEventListener('click', (e) => {
    const card = e.target.closest('.cart-item');
    if (!card) return;
    const idx = Number(card.dataset.cartIdx);
    const item = state.cart[idx];
    if (!item) return;

    const actBtn = e.target.closest('[data-cart-action]');
    if (actBtn) {
      const act = actBtn.dataset.cartAction;
      if (act === 'remove') state.cart.splice(idx, 1);
      if (act === 'dec') {
        if (item.cantidad > 1) item.cantidad -= 1;
        else state.cart.splice(idx, 1);
      }
      if (act === 'inc') {
        if (item.cantidad < item.stock) item.cantidad += 1;
        else toast(`Máximo en stock: ${item.stock}`, 'warn');
      }
      renderCart();
      return;
    }

    const discBtn = e.target.closest('[data-disc]');
    if (discBtn) {
      const pct = Number(discBtn.dataset.disc);
      item.precio_final_unit = Math.round(item.precio_estimado_unit * (1 - pct / 100));
      renderCart();
    }
  });

  el.cartContainer.addEventListener('input', (e) => {
    if (!e.target.matches('[data-cart-price]')) return;
    const card = e.target.closest('.cart-item');
    const idx = Number(card.dataset.cartIdx);
    const item = state.cart[idx];
    if (!item) return;
    const val = Math.max(0, Number(e.target.value || 0));
    item.precio_final_unit = val;
    const subEl = card.querySelector('[data-cart-subtotal]');
    if (subEl) subEl.textContent = formatMoney(val * item.cantidad);
    updateCartSummary();
  });

  el.btnClearCart.addEventListener('click', () => {
    state.cart = [];
    renderCart();
  });

  el.btnConfirmSale.addEventListener('click', confirmSale);
  document.getElementById('btn-refresh-pos').addEventListener('click', () => loadData(true));
  document.getElementById('btn-refresh-history').addEventListener('click', () => loadData(true));

  // Etiquetas events
  document.querySelectorAll('[data-code-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.codeType = btn.dataset.codeType;
      document.querySelectorAll('[data-code-type]').forEach((b) => b.classList.toggle('active', b === btn));
      renderLabels();
    });
  });

  el.labelCopies.addEventListener('input', renderLabels);
  el.optShowName.addEventListener('change', renderLabels);
  el.optShowPrice.addEventListener('change', renderLabels);

  el.labelChecks.addEventListener('change', (e) => {
    const sku = e.target.dataset.labelSku;
    if (!sku) return;
    if (e.target.checked) state.selectedSkus.add(sku);
    else state.selectedSkus.delete(sku);
    renderLabels();
  });

  document.getElementById('btn-select-all').addEventListener('click', () => {
    state.products.forEach((p) => state.selectedSkus.add(p.sku));
    renderLabelChecks();
    renderLabels();
  });

  document.getElementById('btn-select-none').addEventListener('click', () => {
    state.selectedSkus.clear();
    renderLabelChecks();
    renderLabels();
  });

  document.getElementById('btn-print-labels').addEventListener('click', () => {
    if (!state.selectedSkus.size) {
      toast('Selecciona al menos un producto para imprimir', 'warn');
      return;
    }
    window.print();
  });

  el.labelGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-download-card]');
    if (!btn) return;
    downloadLabelPng(btn.dataset.downloadCard, btn.dataset.dlSku, btn.dataset.dlName, btn.dataset.dlPrice);
  });

  // Anular venta desde historial
  el.historyTbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-void]');
    if (!btn) return;
    const idVenta = btn.dataset.void;
    if (!confirm(`¿Anular la venta ${idVenta}? Las unidades volverán al inventario.`)) return;
    try {
      const res = await api.voidSale(idVenta);
      state.products = res.products;
      state.sales = res.sales;
      renderQuickProducts();
      renderHistory();
      toast('Venta anulada y stock restaurado', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Config modal
  function openConfigModal() {
    const cfg = getConfig();
    el.cfgUrl.value = cfg.scriptUrl || '';
    el.cfgKey.value = cfg.apiKey || '';
    el.cfgCurrency.value = cfg.currency || 'COP';
    el.cfgTestResult.style.display = 'none';
    el.modalConfig.classList.add('open');
  }
  el.syncChip.addEventListener('click', openConfigModal);
  document.getElementById('btn-banner-connect').addEventListener('click', openConfigModal);

  document.getElementById('btn-save-config').addEventListener('click', async () => {
    const url = el.cfgUrl.value.trim();
    const key = el.cfgKey.value.trim();
    saveConfig({ currency: el.cfgCurrency.value });
    if (!url) {
      saveConfig({ scriptUrl: '', apiKey: '', sheetName: '', sheetUrl: '' });
      el.modalConfig.classList.remove('open');
      loadData(false);
      return;
    }
    el.cfgTestResult.style.display = 'flex';
    el.cfgTestResult.className = 'notice-banner';
    el.cfgTestResult.textContent = 'Probando conexión...';
    try {
      const res = await api.ping(url, key);
      saveConfig({ scriptUrl: url, apiKey: key, sheetName: res.sheetName || '', sheetUrl: res.sheetUrl || '' });
      el.cfgTestResult.className = 'notice-banner ok';
      el.cfgTestResult.textContent = `Conectado a "${res.sheetName || 'Google Sheets'}".`;
      toast('Conectado a Google Sheets', 'success');
      await loadData(false);
      setTimeout(() => el.modalConfig.classList.remove('open'), 650);
    } catch (err) {
      el.cfgTestResult.className = 'notice-banner';
      el.cfgTestResult.textContent = 'Error: ' + err.message;
    }
  });

  document.getElementById('btn-disconnect-sheets').addEventListener('click', () => {
    saveConfig({ scriptUrl: '', apiKey: '', sheetName: '', sheetUrl: '' });
    el.modalConfig.classList.remove('open');
    loadData(false);
  });

  // Sincronización instantánea con App 1 en modo local
  onExternalUpdate(() => {
    if (!isRemoteConfigured()) {
      loadData(false);
    }
  });

  // Inicializar parámetros URL (ej. ventas.html?tab=etiquetas&sku=CAM-NEG-M)
  const initialTab = getUrlParam('tab');
  const initialSku = getUrlParam('sku');
  if (initialSku) {
    state.selectedSkus.clear();
    state.selectedSkus.add(initialSku);
  }
  loadData(false).then(() => {
    if (initialTab && ['escaner', 'etiquetas', 'historial'].includes(initialTab)) {
      switchTab(initialTab);
    }
  });
})();
