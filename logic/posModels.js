import { CATALOG, SHIFT_CODES, sanitizeText } from '../data/storage.js';

const METHODS = Object.freeze(['Punto', 'Pago Móvil', 'Bolívares', 'Divisa']);

export class CalculadoraPOS {
  static toCents(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 100);
  }

  static fromCents(cents) {
    const intCents = Number.isFinite(cents) ? Math.round(cents) : 0;
    return intCents / 100;
  }

  static parseDecimalInput(raw) {
    if (typeof raw !== 'string') return NaN;
    const normalized = raw.replace(',', '.').trim();
    if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
    const val = Number.parseFloat(normalized);
    return Number.isFinite(val) && val >= 0 ? val : NaN;
  }

  static sanitizeDecimalString(raw) {
    if (typeof raw !== 'string') return '';
    let cleaned = raw.replace(/[^0-9.,]/g, '');
    const sepMatch = cleaned.match(/[.,]/);
    if (sepMatch) {
      const idx = sepMatch.index;
      cleaned = cleaned.slice(0, idx + 1) + cleaned.slice(idx + 1).replace(/[.,]/g, '');
    }
    return cleaned;
  }

  static sanitizeReference(raw) {
    if (typeof raw !== 'string') return '';
    return raw.replace(/\D/g, '').slice(0, 4);
  }

  static computeVesCentsFromUsdCents(usdCents, rate) {
    const safeRate = Number(rate);
    if (!Number.isFinite(safeRate) || safeRate <= 0 || usdCents <= 0) return 0;
    return Math.round((usdCents * safeRate) / 100);
  }

  static computeUsdCentsFromVesCents(vesCents, rate) {
    const safeRate = Number(rate);
    if (!Number.isFinite(safeRate) || safeRate <= 0 || vesCents <= 0) return 0;
    return Math.round((vesCents * 100) / safeRate);
  }

  static formatUsdFromCents(cents) {
    return `$${CalculadoraPOS.fromCents(cents).toFixed(2)}`;
  }

  static formatBsFromCents(cents) {
    const amount = CalculadoraPOS.fromCents(cents);
    return `Bs ${amount.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

export class CarritoVenta {
  #items = [];

  addItem(name, price) {
    const cleanName = sanitizeText(String(name || ''), 80);
    const priceCents = CalculadoraPOS.toCents(price);
    if (!cleanName || priceCents <= 0) return false;

    this.#items.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: cleanName,
      priceCents
    });
    return true;
  }

  removeItem(itemId) {
    this.#items = this.#items.filter((item) => item.id !== itemId);
  }

  clear() {
    this.#items = [];
  }

  getTotalUsdCents() {
    return this.#items.reduce((sum, item) => sum + item.priceCents, 0);
  }

  getItemsSnapshot() {
    return this.#items.map((item) => ({
      id: item.id,
      name: item.name,
      price: CalculadoraPOS.fromCents(item.priceCents)
    }));
  }

  getItemNames() {
    return this.#items.map((item) => item.name);
  }
}

export class GestorPOS {
  #localStore;
  #repo;
  #catalog;
  #shiftCodes;

  #activeShift = null;
  #bcvRate = 0;
  #activeCategory = 'Bebidas';
  #carrito = new CarritoVenta();
  #selectedPayment = null;
  #pagoMovilRef = '';
  #bolivaresRaw = '';
  #divisaRaw = '';
  #salesHistory = [];
  #allShiftsSales = [];

  constructor({ localStore, repo, catalog = CATALOG, shiftCodes = SHIFT_CODES }) {
    this.#localStore = localStore;
    this.#repo = repo;
    this.#catalog = catalog;
    this.#shiftCodes = shiftCodes;
  }

  getActiveShift() {
    return this.#activeShift;
  }

  getActiveCategory() {
    return this.#activeCategory;
  }

  getBcvRate() {
    return this.#bcvRate;
  }

  getSelectedPayment() {
    return this.#selectedPayment;
  }

  getPagoMovilRef() {
    return this.#pagoMovilRef;
  }

  getBolivaresRaw() {
    return this.#bolivaresRaw;
  }

  getDivisaRaw() {
    return this.#divisaRaw;
  }

  getProductsByCategory(category) {
    const list = this.#catalog[category] || this.#catalog.Bebidas || [];
    return list.map((p) => ({ name: p.name, price: p.price }));
  }

  setCategory(category) {
    if (this.#catalog[category]) {
      this.#activeCategory = category;
    }
    return this.#activeCategory;
  }

  addProductToCart(name, price) {
    return this.#carrito.addItem(name, price);
  }

  removeItemFromCart(itemId) {
    this.#carrito.removeItem(itemId);
  }

  getCartItems() {
    return this.#carrito.getItemsSnapshot();
  }

  selectPaymentMethod(method) {
    if (!METHODS.includes(method)) return false;
    this.#selectedPayment = method;
    this.resetPaymentFields();
    return true;
  }

  resetPaymentFields() {
    this.#pagoMovilRef = '';
    this.#bolivaresRaw = '';
    this.#divisaRaw = '';
  }

  setPagoMovilRef(raw) {
    this.#pagoMovilRef = CalculadoraPOS.sanitizeReference(raw);
    return this.#pagoMovilRef;
  }

  setPaymentAmount(currency, raw) {
    const cleaned = CalculadoraPOS.sanitizeDecimalString(raw);
    if (currency === 'ves') {
      this.#bolivaresRaw = cleaned;
    } else if (currency === 'usd') {
      this.#divisaRaw = cleaned;
    }
    return cleaned;
  }

  getOrderTotals() {
    const totalUsdCents = this.#carrito.getTotalUsdCents();
    const totalVesCents = CalculadoraPOS.computeVesCentsFromUsdCents(totalUsdCents, this.#bcvRate);
    return {
      totalUsdCents,
      totalVesCents,
      totalUsdFormatted: CalculadoraPOS.formatUsdFromCents(totalUsdCents),
      totalVesFormatted: CalculadoraPOS.formatBsFromCents(totalVesCents)
    };
  }

  evaluatePaymentState() {
    const { totalUsdCents, totalVesCents } = this.getOrderTotals();
    const result = {
      canRegister: false,
      bolivaresStatus: { state: 'neutral', text: '' },
      divisaStatus: { state: 'neutral', text: '' }
    };

    if (this.#selectedPayment === 'Bolívares') {
      const paidBs = CalculadoraPOS.parseDecimalInput(this.#bolivaresRaw);
      const paidBsCents = CalculadoraPOS.toCents(paidBs);

      if (totalUsdCents <= 0) {
        result.bolivaresStatus = { state: 'neutral', text: 'Agrega productos al pedido primero.' };
      } else if (Number.isNaN(paidBs)) {
        result.bolivaresStatus = {
          state: 'neutral',
          text: `Mínimo requerido: ${CalculadoraPOS.formatBsFromCents(totalVesCents)}`
        };
      } else if (paidBsCents < totalVesCents) {
        result.bolivaresStatus = {
          state: 'error',
          text: `El monto es menor al precio de la compra (mínimo ${CalculadoraPOS.formatBsFromCents(totalVesCents)}).`
        };
      } else {
        const surplusBsCents = Math.max(0, paidBsCents - totalVesCents);
        result.bolivaresStatus = {
          state: 'ok',
          text:
            surplusBsCents > 0
              ? `Se registrará: ${CalculadoraPOS.formatBsFromCents(paidBsCents)} | Sobrante: ${CalculadoraPOS.formatBsFromCents(surplusBsCents)}`
              : `Monto exacto cubierto: ${CalculadoraPOS.formatBsFromCents(paidBsCents)}`
        };
      }
    }

    if (this.#selectedPayment === 'Divisa') {
      const paidUsd = CalculadoraPOS.parseDecimalInput(this.#divisaRaw);
      const paidUsdCents = CalculadoraPOS.toCents(paidUsd);

      if (totalUsdCents <= 0) {
        result.divisaStatus = { state: 'neutral', text: 'Agrega productos al pedido primero.' };
      } else if (Number.isNaN(paidUsd)) {
        const suggestedMin = Math.max(1, Math.ceil(CalculadoraPOS.fromCents(totalUsdCents)));
        result.divisaStatus = {
          state: 'neutral',
          text: `Mínimo requerido: ${CalculadoraPOS.formatUsdFromCents(totalUsdCents)} (ej. ${suggestedMin}).`
        };
      } else if (paidUsdCents < totalUsdCents) {
        result.divisaStatus = {
          state: 'error',
          text: `El monto en divisa no puede ser menor a ${CalculadoraPOS.formatUsdFromCents(totalUsdCents)}.`
        };
      } else {
        const surplusUsdCents = Math.max(0, paidUsdCents - totalUsdCents);
        result.divisaStatus = {
          state: 'ok',
          text:
            surplusUsdCents > 0
              ? `Se registrará: ${CalculadoraPOS.formatUsdFromCents(paidUsdCents)} | Sobrante: ${CalculadoraPOS.formatUsdFromCents(surplusUsdCents)}`
              : `Monto exacto cubierto: ${CalculadoraPOS.formatUsdFromCents(paidUsdCents)}`
        };
      }
    }

    if (!this.#activeShift || !this.#selectedPayment || totalUsdCents <= 0) {
      return result;
    }

    if (this.#selectedPayment === 'Pago Móvil') {
      result.canRegister = /^\d{4}$/.test(this.#pagoMovilRef);
      return result;
    }

    if (this.#selectedPayment === 'Bolívares') {
      const paidBs = CalculadoraPOS.parseDecimalInput(this.#bolivaresRaw);
      result.canRegister = !Number.isNaN(paidBs) && CalculadoraPOS.toCents(paidBs) >= totalVesCents;
      return result;
    }

    if (this.#selectedPayment === 'Divisa') {
      const paidUsd = CalculadoraPOS.parseDecimalInput(this.#divisaRaw);
      result.canRegister = !Number.isNaN(paidUsd) && CalculadoraPOS.toCents(paidUsd) >= totalUsdCents;
      return result;
    }

    result.canRegister = true;
    return result;
  }

  unlockShift(rawCode) {
    const code = String(rawCode || '').trim();
    const shiftName = this.#shiftCodes[code] || null;
    if (!shiftName) return null;
    this.#activeShift = shiftName;
    return shiftName;
  }

  loadInitialRateFromLocal() {
    const localRate = this.#localStore.loadRate();
    if (localRate > 0) {
      this.#bcvRate = localRate;
    }
    return this.#bcvRate;
  }

  async syncRateOnStart() {
    const localRate = this.loadInitialRateFromLocal();
    try {
      const cloudRate = await this.#repo.fetchGlobalRate();
      if (typeof cloudRate === 'number' && cloudRate > 0) {
        this.#bcvRate = cloudRate;
        this.#localStore.saveRate(cloudRate);
        return cloudRate;
      }
    } catch (err) {
      console.warn('No se pudo leer la tasa desde Supabase:', err);
    }
    return localRate;
  }

  async updateRate(rawRate) {
    const parsed = Number.parseFloat(rawRate);
    const safeRate = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    this.#bcvRate = safeRate;
    this.#localStore.saveRate(safeRate);

    try {
      await this.#repo.saveGlobalRate(safeRate);
      return { rate: safeRate, synced: true };
    } catch (err) {
      console.warn('No se pudo guardar la tasa en Supabase:', err);
      return { rate: safeRate, synced: false };
    }
  }

  #rebuildAllShiftsFromCache() {
    const t1 = this.#localStore.loadSales('Turno 1');
    const t2 = this.#localStore.loadSales('Turno 2');
    this.#allShiftsSales = [...t1, ...t2];
  }

  async loadShiftAndCloseout() {
    if (!this.#activeShift) return { status: 'no-shift' };

    this.#salesHistory = this.#localStore.loadSales(this.#activeShift);
    this.#rebuildAllShiftsFromCache();

    if (!this.#repo.isConfigured()) {
      return {
        status: 'local-only',
        message: 'Modo local/caché: configura credenciales de Supabase para sincronizar.'
      };
    }

    let shiftSynced = false;
    try {
      const cloudSales = await this.#repo.fetchShiftSales(this.#activeShift);
      if (Array.isArray(cloudSales)) {
        this.#salesHistory = cloudSales;
        this.#localStore.saveSales(this.#activeShift, this.#salesHistory);
        shiftSynced = true;
      }
    } catch (err) {
      console.error(err);
    }

    await this.refreshAllShiftsCloseout();

    return {
      status: shiftSynced ? 'synced' : 'offline',
      message: shiftSynced
        ? `Conectado a Supabase (${this.#activeShift}).`
        : 'Sin conexión con Supabase; mostrando respaldo local del dispositivo.'
    };
  }

  async refreshAllShiftsCloseout() {
    this.#rebuildAllShiftsFromCache();
    if (!this.#repo.isConfigured()) return false;

    try {
      const allToday = await this.#repo.fetchAllTodaySales();
      if (Array.isArray(allToday)) {
        this.#allShiftsSales = allToday;
        const byT1 = allToday.filter((s) => s.shift === 'Turno 1');
        const byT2 = allToday.filter((s) => s.shift === 'Turno 2');
        if (byT1.length > 0) this.#localStore.saveSales('Turno 1', byT1);
        if (byT2.length > 0) this.#localStore.saveSales('Turno 2', byT2);
        return true;
      }
    } catch (err) {
      console.error('Error al cargar cuadre de ambos turnos:', err);
    }
    return false;
  }

  async registerSale() {
    const state = this.evaluatePaymentState();
    if (!state.canRegister) return null;

    const { totalUsdCents, totalVesCents } = this.getOrderTotals();
    const now = new Date();
    const timeStr = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });

    let recordedUsdCents = totalUsdCents;
    let recordedVesCents = totalVesCents;
    let surplusUsdCents = 0;
    let surplusVesCents = 0;
    let receivedNote = null;

    if (this.#selectedPayment === 'Bolívares') {
      const paidBs = CalculadoraPOS.parseDecimalInput(this.#bolivaresRaw);
      const paidBsCents = CalculadoraPOS.toCents(paidBs);
      recordedVesCents = paidBsCents;
      recordedUsdCents = CalculadoraPOS.computeUsdCentsFromVesCents(paidBsCents, this.#bcvRate);
      surplusVesCents = Math.max(0, paidBsCents - totalVesCents);
      surplusUsdCents = CalculadoraPOS.computeUsdCentsFromVesCents(surplusVesCents, this.#bcvRate);
      receivedNote = `Compra: ${CalculadoraPOS.formatBsFromCents(totalVesCents)}`;
    } else if (this.#selectedPayment === 'Divisa') {
      const paidUsd = CalculadoraPOS.parseDecimalInput(this.#divisaRaw);
      const paidUsdCents = CalculadoraPOS.toCents(paidUsd);
      recordedUsdCents = paidUsdCents;
      recordedVesCents = CalculadoraPOS.computeVesCentsFromUsdCents(paidUsdCents, this.#bcvRate);
      surplusUsdCents = Math.max(0, paidUsdCents - totalUsdCents);
      surplusVesCents = CalculadoraPOS.computeVesCentsFromUsdCents(surplusUsdCents, this.#bcvRate);
      receivedNote = `Compra: ${CalculadoraPOS.formatUsdFromCents(totalUsdCents)}`;
    }

    const sale = {
      id: Date.now(),
      shift: this.#activeShift,
      time: timeStr,
      items: this.#carrito.getItemNames(),
      method: this.#selectedPayment,
      ref: this.#selectedPayment === 'Pago Móvil' ? this.#pagoMovilRef : null,
      receivedNote,
      orderUsd: CalculadoraPOS.fromCents(totalUsdCents),
      orderVes: CalculadoraPOS.fromCents(totalVesCents),
      amountUsd: CalculadoraPOS.fromCents(recordedUsdCents),
      amountVes: CalculadoraPOS.fromCents(recordedVesCents),
      surplusUsd: CalculadoraPOS.fromCents(surplusUsdCents),
      surplusVes: CalculadoraPOS.fromCents(surplusVesCents)
    };

    this.#salesHistory.unshift(sale);
    this.#localStore.saveSales(this.#activeShift, this.#salesHistory);
    this.#allShiftsSales = [sale, ...this.#allShiftsSales.filter((s) => s.id !== sale.id)];

    this.#carrito.clear();
    this.#selectedPayment = null;
    this.resetPaymentFields();

    let synced = false;
    try {
      await this.#repo.insertSale(sale);
      await this.refreshAllShiftsCloseout();
      synced = true;
    } catch (err) {
      console.error(err);
    }

    return { sale, synced };
  }

  #getSaleCents(sale) {
    const rate = this.#bcvRate;
    if (sale.method === 'Bolívares') {
      const vesCents =
        typeof sale.amountVes === 'number' && sale.amountVes > 0
          ? CalculadoraPOS.toCents(sale.amountVes)
          : CalculadoraPOS.computeVesCentsFromUsdCents(CalculadoraPOS.toCents(sale.amountUsd), rate);
      const usdCents = CalculadoraPOS.computeUsdCentsFromVesCents(vesCents, rate);
      const sVesCents = CalculadoraPOS.toCents(sale.surplusVes || 0);
      const sUsdCents = CalculadoraPOS.computeUsdCentsFromVesCents(sVesCents, rate);
      return { usdCents, vesCents, surplusUsdCents: sUsdCents, surplusVesCents: sVesCents };
    }

    if (sale.method === 'Divisa') {
      const usdCents = CalculadoraPOS.toCents(sale.amountUsd);
      const vesCents = CalculadoraPOS.computeVesCentsFromUsdCents(usdCents, rate);
      const sUsdCents = CalculadoraPOS.toCents(sale.surplusUsd || 0);
      const sVesCents = CalculadoraPOS.computeVesCentsFromUsdCents(sUsdCents, rate);
      return { usdCents, vesCents, surplusUsdCents: sUsdCents, surplusVesCents: sVesCents };
    }

    const usdCents = CalculadoraPOS.toCents(sale.amountUsd);
    const vesCents = CalculadoraPOS.computeVesCentsFromUsdCents(usdCents, rate);
    return { usdCents, vesCents, surplusUsdCents: 0, surplusVesCents: 0 };
  }

  aggregateList(list) {
    const byMethod = {
      Punto: { usdCents: 0, vesCents: 0 },
      'Pago Móvil': { usdCents: 0, vesCents: 0 },
      Bolívares: { usdCents: 0, vesCents: 0 },
      Divisa: { usdCents: 0, vesCents: 0 }
    };

    let grandTotalUsdCents = 0;
    let grandTotalVesCents = 0;
    let totalSurplusUsdCents = 0;
    let totalSurplusVesCents = 0;

    for (const sale of list) {
      const { usdCents, vesCents, surplusUsdCents, surplusVesCents } = this.#getSaleCents(sale);
      if (byMethod[sale.method]) {
        byMethod[sale.method].usdCents += usdCents;
        byMethod[sale.method].vesCents += vesCents;
      }
      grandTotalUsdCents += usdCents;
      grandTotalVesCents += vesCents;
      totalSurplusUsdCents += surplusUsdCents;
      totalSurplusVesCents += surplusVesCents;
    }

    const formattedByMethod = {};
    for (const method of METHODS) {
      const pair = byMethod[method];
      formattedByMethod[method] = `${CalculadoraPOS.formatUsdFromCents(pair.usdCents)} / ${CalculadoraPOS.formatBsFromCents(pair.vesCents)}`;
    }

    return {
      count: list.length,
      formattedByMethod,
      surplusFormatted: `${CalculadoraPOS.formatUsdFromCents(totalSurplusUsdCents)} / ${CalculadoraPOS.formatBsFromCents(totalSurplusVesCents)}`,
      grandTotalUsdFormatted: CalculadoraPOS.formatUsdFromCents(grandTotalUsdCents),
      grandTotalVesFormatted: CalculadoraPOS.formatBsFromCents(grandTotalVesCents),
      rawCents: {
        byMethod,
        grandTotalUsdCents,
        grandTotalVesCents,
        totalSurplusUsdCents,
        totalSurplusVesCents
      }
    };
  }

  getShiftSummary() {
    return this.aggregateList(this.#salesHistory);
  }

  getCloseoutSummary() {
    const t1Sales = this.#allShiftsSales.filter((s) => s.shift === 'Turno 1');
    const t2Sales = this.#allShiftsSales.filter((s) => s.shift === 'Turno 2');
    return {
      t1Count: t1Sales.length,
      t2Count: t2Sales.length,
      t1Summary: this.aggregateList(t1Sales),
      t2Summary: this.aggregateList(t2Sales),
      combined: this.aggregateList(this.#allShiftsSales)
    };
  }

  getFormattedSalesLog() {
    const totalCount = this.#salesHistory.length;
    return this.#salesHistory.map((sale, idx) => {
      const { usdCents, vesCents, surplusUsdCents, surplusVesCents } = this.#getSaleCents(sale);
      const counts = {};
      for (const name of sale.items) {
        counts[name] = (counts[name] || 0) + 1;
      }
      const itemsSummary = Object.entries(counts)
        .map(([name, qty]) => (qty > 1 ? `${qty}x ${name}` : name))
        .join(', ');

      let surplusLabel = null;
      if (sale.method === 'Bolívares' && surplusVesCents > 0) {
        surplusLabel = `Sobrante: ${CalculadoraPOS.formatBsFromCents(surplusVesCents)}`;
      } else if (sale.method === 'Divisa' && surplusUsdCents > 0) {
        surplusLabel = `Sobrante: ${CalculadoraPOS.formatUsdFromCents(surplusUsdCents)}`;
      }

      return {
        saleNumber: totalCount - idx,
        shift: sale.shift || '',
        method: sale.method,
        ref: sale.ref || null,
        receivedNote: sale.receivedNote || null,
        surplusLabel,
        time: sale.time || '',
        itemsSummary,
        usdFormatted: CalculadoraPOS.formatUsdFromCents(usdCents),
        vesFormatted: CalculadoraPOS.formatBsFromCents(vesCents)
      };
    });
  }

  hasSalesInActiveShift() {
    return Boolean(this.#activeShift && this.#salesHistory.length > 0);
  }

  async resetCurrentShift() {
    if (!this.hasSalesInActiveShift()) return { cleared: false, synced: false };

    const shift = this.#activeShift;
    this.#salesHistory = [];
    this.#localStore.saveSales(shift, []);

    let synced = false;
    try {
      await this.#repo.deleteShiftSales(shift);
      await this.refreshAllShiftsCloseout();
      synced = true;
    } catch (err) {
      console.error(err);
    }

    return { cleared: true, synced, shift };
  }

  getPdfReportData() {
    const closeout = this.getCloseoutSummary();
    const orderedSales = [...this.#allShiftsSales].reverse().map((sale, idx) => {
      const { usdCents, vesCents, surplusUsdCents, surplusVesCents } = this.#getSaleCents(sale);
      const counts = {};
      for (const name of sale.items) {
        counts[name] = (counts[name] || 0) + 1;
      }
      const itemsText = Object.entries(counts)
        .map(([name, qty]) => (qty > 1 ? `${qty}x ${name}` : name))
        .join(', ');

      const extraParts = [
        sale.ref ? `Ref:${sale.ref}` : null,
        sale.receivedNote || null,
        sale.method === 'Bolívares' && surplusVesCents > 0
          ? `Sobr:${CalculadoraPOS.formatBsFromCents(surplusVesCents)}`
          : null,
        sale.method === 'Divisa' && surplusUsdCents > 0
          ? `Sobr:${CalculadoraPOS.formatUsdFromCents(surplusUsdCents)}`
          : null
      ].filter(Boolean);

      return {
        index: idx + 1,
        shift: sale.shift || '-',
        time: sale.time || '',
        method: sale.method,
        usdFormatted: CalculadoraPOS.formatUsdFromCents(usdCents),
        vesFormatted: CalculadoraPOS.formatBsFromCents(vesCents),
        extraText: extraParts.join(' | '),
        itemsText
      };
    });

    return {
      rateFormatted: CalculadoraPOS.formatBsFromCents(CalculadoraPOS.toCents(this.#bcvRate)),
      t1Summary: closeout.t1Summary,
      t2Summary: closeout.t2Summary,
      combined: closeout.combined,
      sales: orderedSales
    };
  }
}
