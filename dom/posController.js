import { LocalStore, getTodayDateStr } from '../data/storage.js';
import { SupabaseRepository } from '../data/supabaseClient.js';
import { CalculadoraPOS, GestorPOS } from '../logic/posModels.js';

function createTextEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

class POSController {
  #gestor;
  #els;

  constructor(gestor) {
    this.#gestor = gestor;
    this.#els = {
      shiftModal: document.getElementById('shiftModal'),
      shiftForm: document.getElementById('shiftForm'),
      shiftCodeInput: document.getElementById('shiftCodeInput'),
      shiftError: document.getElementById('shiftError'),
      btnOpenShiftModal: document.getElementById('btnOpenShiftModal'),
      activeShiftBadge: document.getElementById('activeShiftBadge'),
      bcvRate: document.getElementById('bcvRate'),
      tabBebidas: document.getElementById('tabBebidas'),
      tabPostres: document.getElementById('tabPostres'),
      productsGrid: document.getElementById('productsGrid'),
      orderList: document.getElementById('orderList'),
      totalUsd: document.getElementById('totalUsd'),
      totalVes: document.getElementById('totalVes'),
      paymentMethods: document.getElementById('paymentMethods'),
      refBox: document.getElementById('refBox'),
      pagoMovilRef: document.getElementById('pagoMovilRef'),
      bolivaresBox: document.getElementById('bolivaresBox'),
      bolivaresAmount: document.getElementById('bolivaresAmount'),
      bolivaresHint: document.getElementById('bolivaresHint'),
      divisaBox: document.getElementById('divisaBox'),
      divisaAmount: document.getElementById('divisaAmount'),
      divisaHint: document.getElementById('divisaHint'),
      btnRegister: document.getElementById('btnRegister'),
      btnResetShift: document.getElementById('btnResetShift'),
      syncStatus: document.getElementById('syncStatus'),
      statPunto: document.getElementById('statPunto'),
      statPagoMovil: document.getElementById('statPagoMovil'),
      statBolivares: document.getElementById('statBolivares'),
      statDivisa: document.getElementById('statDivisa'),
      statSobrantes: document.getElementById('statSobrantes'),
      grandTotalUsd: document.getElementById('grandTotalUsd'),
      grandTotalVes: document.getElementById('grandTotalVes'),
      salesCount: document.getElementById('salesCount'),
      salesLog: document.getElementById('salesLog'),
      btnRefreshCloseout: document.getElementById('btnRefreshCloseout'),
      btnDownloadPdf: document.getElementById('btnDownloadPdf'),
      closeoutCountT1: document.getElementById('closeoutCountT1'),
      closeoutCountT2: document.getElementById('closeoutCountT2'),
      closeoutPunto: document.getElementById('closeoutPunto'),
      closeoutPagoMovil: document.getElementById('closeoutPagoMovil'),
      closeoutBolivares: document.getElementById('closeoutBolivares'),
      closeoutDivisa: document.getElementById('closeoutDivisa'),
      closeoutSobrantes: document.getElementById('closeoutSobrantes'),
      closeoutGrandUsd: document.getElementById('closeoutGrandUsd'),
      closeoutGrandVes: document.getElementById('closeoutGrandVes'),
      viewSale: document.getElementById('viewSale'),
      viewShift: document.getElementById('viewShift'),
      viewCloseout: document.getElementById('viewCloseout'),
      mnavSale: document.getElementById('mnavSale'),
      mnavShift: document.getElementById('mnavShift'),
      mnavCloseout: document.getElementById('mnavCloseout')
    };
  }

  init() {
    this.#bindEvents();
    this.#registerServiceWorker();

    const initialRate = this.#gestor.loadInitialRateFromLocal();
    this.#els.bcvRate.value = initialRate.toFixed(2);

    this.renderProducts();
    this.renderCart();
    this.renderShiftStats();
    this.renderSalesLog();
    this.renderCloseout();
    this.openShiftModal();
  }

  #bindEvents() {
    this.#els.shiftForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.#handleUnlockShift();
    });

    this.#els.btnOpenShiftModal.addEventListener('click', () => this.openShiftModal());

    this.#els.bcvRate.addEventListener('change', async () => {
      const { rate, synced } = await this.#gestor.updateRate(this.#els.bcvRate.value);
      this.#els.bcvRate.value = rate.toFixed(2);
      this.refreshCalculationsAndSummaries();
      if (!synced) {
        this.#els.syncStatus.textContent = 'Tasa guardada localmente; sin sincronización con Supabase.';
      }
    });

    this.#els.tabBebidas.addEventListener('click', () => this.#selectCategory('Bebidas'));
    this.#els.tabPostres.addEventListener('click', () => this.#selectCategory('Postres'));

    this.#els.paymentMethods.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-method]');
      if (!btn) return;
      this.#selectPayment(btn.dataset.method, btn);
    });

    this.#els.pagoMovilRef.addEventListener('input', () => {
      this.#els.pagoMovilRef.value = this.#gestor.setPagoMovilRef(this.#els.pagoMovilRef.value);
      this.#syncPaymentUI();
    });

    this.#els.bolivaresAmount.addEventListener('input', () => {
      this.#els.bolivaresAmount.value = this.#gestor.setPaymentAmount('ves', this.#els.bolivaresAmount.value);
      this.#syncPaymentUI();
    });

    this.#els.divisaAmount.addEventListener('input', () => {
      this.#els.divisaAmount.value = this.#gestor.setPaymentAmount('usd', this.#els.divisaAmount.value);
      this.#syncPaymentUI();
    });

    this.#els.btnRegister.addEventListener('click', () => this.#handleRegisterSale());
    this.#els.btnResetShift.addEventListener('click', () => this.#handleResetShift());

    this.#els.btnRefreshCloseout.addEventListener('click', async () => {
      await this.#gestor.refreshAllShiftsCloseout();
      this.renderCloseout();
    });

    this.#els.btnDownloadPdf.addEventListener('click', () => this.#handleDownloadPdf());

    document.querySelectorAll('.mobile-nav button[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => this.#switchMobileTab(btn.dataset.tab));
    });
  }

  #registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./service-worker.js').catch((err) => {
          console.warn('Error al registrar Service Worker:', err);
        });
      });
    }
  }

  openShiftModal() {
    this.#els.shiftCodeInput.value = '';
    this.#els.shiftError.textContent = '';
    this.#els.shiftModal.classList.remove('hidden');
    setTimeout(() => this.#els.shiftCodeInput.focus(), 50);
  }

  async #handleUnlockShift() {
    const shiftName = this.#gestor.unlockShift(this.#els.shiftCodeInput.value);
    if (!shiftName) {
      this.#els.shiftError.textContent = 'Código inválido. Usa el código de Turno 1 o Turno 2.';
      return;
    }

    this.#els.activeShiftBadge.textContent = shiftName;
    this.#els.shiftModal.classList.add('hidden');
    this.#els.syncStatus.textContent = `Sincronizando ${shiftName} con Supabase...`;

    const syncedRate = await this.#gestor.syncRateOnStart();
    this.#els.bcvRate.value = syncedRate.toFixed(2);

    const syncResult = await this.#gestor.loadShiftAndCloseout();
    if (syncResult.message) {
      this.#els.syncStatus.textContent = syncResult.message;
    }

    this.refreshCalculationsAndSummaries();
  }

  #switchMobileTab(tab) {
    const views = {
      sale: this.#els.viewSale,
      shift: this.#els.viewShift,
      closeout: this.#els.viewCloseout
    };
    const buttons = {
      sale: this.#els.mnavSale,
      shift: this.#els.mnavShift,
      closeout: this.#els.mnavCloseout
    };

    Object.entries(views).forEach(([key, el]) => {
      if (el) el.classList.toggle('mobile-hidden', key !== tab);
    });
    Object.entries(buttons).forEach(([key, btn]) => {
      if (btn) btn.classList.toggle('active', key === tab);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  #selectCategory(category) {
    const active = this.#gestor.setCategory(category);
    this.#els.tabBebidas.classList.toggle('active', active === 'Bebidas');
    this.#els.tabPostres.classList.toggle('active', active === 'Postres');
    this.renderProducts();
  }

  renderProducts() {
    this.#els.productsGrid.textContent = '';
    const products = this.#gestor.getProductsByCategory(this.#gestor.getActiveCategory());

    const fragment = document.createDocumentFragment();
    for (const prod of products) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-product';

      const infoDiv = document.createElement('div');
      infoDiv.appendChild(createTextEl('strong', null, prod.name));
      infoDiv.appendChild(createTextEl('span', 'price', `$${prod.price.toFixed(2)}`));

      const plusSpan = createTextEl('span', 'add-icon', '+');
      btn.appendChild(infoDiv);
      btn.appendChild(plusSpan);

      btn.addEventListener('click', () => {
        if (this.#gestor.addProductToCart(prod.name, prod.price)) {
          this.renderCart();
        }
      });

      fragment.appendChild(btn);
    }
    this.#els.productsGrid.appendChild(fragment);
  }

  renderCart() {
    this.#els.orderList.textContent = '';
    const items = this.#gestor.getCartItems();

    if (items.length === 0) {
      this.#els.orderList.appendChild(createTextEl('p', 'empty-state', 'Selecciona productos'));
    } else {
      const fragment = document.createDocumentFragment();
      for (const item of items) {
        const row = createTextEl('div', 'order-item', null);
        row.appendChild(createTextEl('span', null, item.name));

        const right = createTextEl('div', 'order-item-right', null);
        right.appendChild(createTextEl('span', null, `$${item.price.toFixed(2)}`));

        const removeBtn = createTextEl('button', 'btn-remove', '✕');
        removeBtn.type = 'button';
        removeBtn.title = 'Quitar producto';
        removeBtn.setAttribute('aria-label', `Quitar ${item.name}`);
        removeBtn.addEventListener('click', () => {
          this.#gestor.removeItemFromCart(item.id);
          this.renderCart();
        });

        right.appendChild(removeBtn);
        row.appendChild(right);
        fragment.appendChild(row);
      }
      this.#els.orderList.appendChild(fragment);
    }

    this.refreshCalculationsAndSummaries();
  }

  #resetPaymentBoxesUI() {
    this.#els.pagoMovilRef.value = '';
    this.#els.bolivaresAmount.value = '';
    this.#els.divisaAmount.value = '';
    this.#els.refBox.classList.remove('visible');
    this.#els.bolivaresBox.classList.remove('visible');
    this.#els.divisaBox.classList.remove('visible');
  }

  #selectPayment(method, btn) {
    if (!this.#gestor.selectPaymentMethod(method)) return;

    this.#els.paymentMethods.querySelectorAll('.btn-pay').forEach((b) => {
      b.classList.toggle('selected', b === btn);
    });

    this.#resetPaymentBoxesUI();

    if (method === 'Pago Móvil') {
      this.#els.refBox.classList.add('visible');
      this.#els.pagoMovilRef.focus();
    } else if (method === 'Bolívares') {
      this.#els.bolivaresBox.classList.add('visible');
      this.#els.bolivaresAmount.focus();
    } else if (method === 'Divisa') {
      this.#els.divisaBox.classList.add('visible');
      this.#els.divisaAmount.focus();
    }

    this.#syncPaymentUI();
  }

  #applyHint(el, statusObj) {
    el.className = 'payment-hint';
    if (statusObj.state === 'error') el.classList.add('error');
    if (statusObj.state === 'ok') el.classList.add('ok');
    el.textContent = statusObj.text;
  }

  #syncPaymentUI() {
    const state = this.#gestor.evaluatePaymentState();
    this.#els.btnRegister.disabled = !state.canRegister;

    if (this.#gestor.getSelectedPayment() === 'Bolívares') {
      this.#applyHint(this.#els.bolivaresHint, state.bolivaresStatus);
    }
    if (this.#gestor.getSelectedPayment() === 'Divisa') {
      this.#applyHint(this.#els.divisaHint, state.divisaStatus);
    }
  }

  refreshCalculationsAndSummaries() {
    const totals = this.#gestor.getOrderTotals();
    this.#els.totalUsd.textContent = totals.totalUsdFormatted;
    this.#els.totalVes.textContent = totals.totalVesFormatted;

    this.#syncPaymentUI();
    this.renderShiftStats();
    this.renderSalesLog();
    this.renderCloseout();
  }

  async #handleRegisterSale() {
    const outcome = await this.#gestor.registerSale();
    if (!outcome) return;

    this.#resetPaymentBoxesUI();
    this.#els.paymentMethods.querySelectorAll('.btn-pay').forEach((b) => b.classList.remove('selected'));

    this.renderCart();
    this.renderShiftStats();
    this.renderSalesLog();
    this.renderCloseout();

    if (outcome.synced) {
      this.#els.syncStatus.textContent = `Venta guardada en Supabase (${outcome.sale.shift}).`;
    } else {
      this.#els.syncStatus.textContent = 'Guardada en caché local; reintenta sincronizar si falló la red.';
    }
  }

  renderShiftStats() {
    const summary = this.#gestor.getShiftSummary();
    this.#els.statPunto.textContent = summary.formattedByMethod.Punto;
    this.#els.statPagoMovil.textContent = summary.formattedByMethod['Pago Móvil'];
    this.#els.statBolivares.textContent = summary.formattedByMethod.Bolívares;
    this.#els.statDivisa.textContent = summary.formattedByMethod.Divisa;
    this.#els.statSobrantes.textContent = summary.surplusFormatted;
    this.#els.grandTotalUsd.textContent = summary.grandTotalUsdFormatted;
    this.#els.grandTotalVes.textContent = summary.grandTotalVesFormatted;
  }

  renderCloseout() {
    const closeout = this.#gestor.getCloseoutSummary();
    this.#els.closeoutCountT1.textContent = `Turno 1: ${closeout.t1Count} ${closeout.t1Count === 1 ? 'venta' : 'ventas'}`;
    this.#els.closeoutCountT2.textContent = `Turno 2: ${closeout.t2Count} ${closeout.t2Count === 1 ? 'venta' : 'ventas'}`;

    this.#els.closeoutPunto.textContent = closeout.combined.formattedByMethod.Punto;
    this.#els.closeoutPagoMovil.textContent = closeout.combined.formattedByMethod['Pago Móvil'];
    this.#els.closeoutBolivares.textContent = closeout.combined.formattedByMethod.Bolívares;
    this.#els.closeoutDivisa.textContent = closeout.combined.formattedByMethod.Divisa;
    this.#els.closeoutSobrantes.textContent = closeout.combined.surplusFormatted;
    this.#els.closeoutGrandUsd.textContent = closeout.combined.grandTotalUsdFormatted;
    this.#els.closeoutGrandVes.textContent = closeout.combined.grandTotalVesFormatted;
  }

  renderSalesLog() {
    this.#els.salesLog.textContent = '';
    const entries = this.#gestor.getFormattedSalesLog();
    this.#els.salesCount.textContent = String(entries.length);

    if (entries.length === 0) {
      this.#els.salesLog.appendChild(
        createTextEl('p', 'empty-state', 'Aún no hay ventas registradas en este turno.')
      );
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
      const card = createTextEl('article', 'sale-entry', null);
      const top = createTextEl('div', 'sale-top', null);
      const badges = createTextEl('div', 'sale-badges', null);

      badges.appendChild(createTextEl('strong', null, `Venta #${entry.saleNumber}`));
      if (entry.shift) badges.appendChild(createTextEl('span', 'badge-shift', entry.shift));
      badges.appendChild(createTextEl('span', 'badge', entry.method));
      if (entry.ref) badges.appendChild(createTextEl('span', 'badge-ref', `Ref: ${entry.ref}`));
      if (entry.receivedNote) badges.appendChild(createTextEl('span', 'badge-ref', entry.receivedNote));
      if (entry.surplusLabel) badges.appendChild(createTextEl('span', 'badge-surplus', entry.surplusLabel));

      top.appendChild(badges);
      top.appendChild(createTextEl('span', 'sale-time', entry.time));

      const itemsEl = createTextEl('div', 'sale-items', entry.itemsSummary);
      const amountsEl = createTextEl('div', 'sale-amounts', null);
      amountsEl.appendChild(createTextEl('span', null, entry.usdFormatted));
      amountsEl.appendChild(createTextEl('span', null, entry.vesFormatted));

      card.appendChild(top);
      card.appendChild(itemsEl);
      card.appendChild(amountsEl);
      fragment.appendChild(card);
    }

    this.#els.salesLog.appendChild(fragment);
  }

  async #handleResetShift() {
    if (!this.#gestor.hasSalesInActiveShift()) return;
    const activeShift = this.#gestor.getActiveShift();
    const confirmed = window.confirm(`¿Seguro que deseas borrar todas las ventas de hoy del ${activeShift}?`);
    if (!confirmed) return;

    const res = await this.#gestor.resetCurrentShift();
    if (!res.cleared) return;

    this.renderShiftStats();
    this.renderSalesLog();
    this.renderCloseout();

    if (res.synced) {
      this.#els.syncStatus.textContent = `Ventas del ${res.shift} eliminadas en Supabase.`;
    } else {
      this.#els.syncStatus.textContent = 'No se pudo borrar en Supabase; revisa conexión o políticas.';
    }
  }

  async #loadJsPdfLib() {
    if (window.jspdf && window.jspdf.jsPDF) return window.jspdf.jsPDF;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('No se pudo cargar jsPDF'));
      document.head.appendChild(script);
    });
    return window.jspdf.jsPDF;
  }

  async #handleDownloadPdf() {
    try {
      const jsPDF = await this.#loadJsPdfLib();
      const doc = new jsPDF({ unit: 'pt', format: 'letter' });
      const report = this.#gestor.getPdfReportData();
      const dateStr = getTodayDateStr();
      const nowTime = new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });

      let y = 45;
      const marginX = 40;
      const pageHeight = doc.internal.pageSize.getHeight();

      const checkPageBreak = (needed = 24) => {
        if (y + needed > pageHeight - 40) {
          doc.addPage();
          y = 45;
        }
      };

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text('CUADRE DE CAJA - CAFETERÍA POS', marginX, y);
      y += 20;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text(`Fecha: ${dateStr}   |   Hora emisión: ${nowTime}   |   Tasa BCV: ${report.rateFormatted}`, marginX, y);
      y += 22;

      const methods = ['Punto', 'Pago Móvil', 'Bolívares', 'Divisa'];
      for (const [label, summary] of [
        ['TURNO 1', report.t1Summary],
        ['TURNO 2', report.t2Summary]
      ]) {
        checkPageBreak(115);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(`${label} (${summary.count} ventas)`, marginX, y);
        y += 15;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        for (const m of methods) {
          doc.text(`• ${m}: ${summary.formattedByMethod[m]}`, marginX + 10, y);
          y += 14;
        }
        doc.text(`• Sobrantes ${label}: ${summary.surplusFormatted}`, marginX + 10, y);
        y += 14;
        doc.setFont('helvetica', 'bold');
        doc.text(`• Total ${label}: ${summary.grandTotalUsdFormatted}  /  ${summary.grandTotalVesFormatted}`, marginX + 10, y);
        y += 20;
      }

checkPageBreak(135);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.text('CUADRE COMBINADO (TURNO 1 + TURNO 2)', marginX, y);
      y += 16;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      for (const m of methods) {
        const v1Usd = CalculadoraPOS.formatUsdFromCents(report.t1Summary.rawCents.byMethod[m].usdCents);
        const v2Usd = CalculadoraPOS.formatUsdFromCents(report.t2Summary.rawCents.byMethod[m].usdCents);
        const vtUsd = CalculadoraPOS.formatUsdFromCents(report.combined.rawCents.byMethod[m].usdCents);
        const vtVes = CalculadoraPOS.formatBsFromCents(report.combined.rawCents.byMethod[m].vesCents);
        doc.text(`• ${m}: ${v1Usd} + ${v2Usd} = ${vtUsd}  |  ${vtVes}`, marginX + 10, y);
        y += 14;
      }

      const s1Usd = CalculadoraPOS.formatUsdFromCents(report.t1Summary.rawCents.totalSurplusUsdCents);
      const s2Usd = CalculadoraPOS.formatUsdFromCents(report.t2Summary.rawCents.totalSurplusUsdCents);
      doc.text(`• Sobrantes sumados: ${s1Usd} + ${s2Usd} = ${report.combined.surplusFormatted}`, marginX + 10, y);
      y += 15;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text(
        `TOTAL GENERAL CAJA: ${report.combined.grandTotalUsdFormatted}  /  ${report.combined.grandTotalVesFormatted}`,
        marginX + 10,
        y
      );
      y += 24;

      checkPageBreak(30);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(`DETALLE DE VENTAS DEL DÍA (${report.sales.length})`, marginX, y);
      y += 16;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      for (const item of report.sales) {
        const extraSuffix = item.extraText ? ` (${item.extraText})` : '';
        const line1 = `#${item.index} [${item.shift}] ${item.time} - ${item.method}: ${item.usdFormatted} / ${item.vesFormatted}${extraSuffix}`;
        const line2 = `   Productos: ${item.itemsText}`;

        checkPageBreak(28);
        doc.text(line1, marginX, y);
        y += 12;
        checkPageBreak(16);
        doc.text(line2, marginX, y);
        y += 15;
      }

      doc.save(`cuadre-caja-${dateStr}.pdf`);
    } catch (err) {
      console.error(err);
      window.alert('No se pudo generar el PDF en este momento. Verifica tu conexión o intenta de nuevo.');
    }
  }
}

const localStore = new LocalStore();
const repo = new SupabaseRepository();
const gestor = new GestorPOS({ localStore, repo });
const controller = new POSController(gestor);
controller.init();
