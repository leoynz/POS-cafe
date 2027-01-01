import { getTodayDateStr, normalizeSaleRecord, sanitizeText } from './storage.js';

const DEFAULT_CONFIG = Object.freeze({
  url: 'https://jggicmxyihbrhzihummh.supabase.co',
  key: 'sb_publishable_rreU_R0AOrLkXN_nM4jr2A_mK0YrAdI',
  salesTable: 'pos_sales',
  settingsTable: 'pos_settings'
});

function mapRowToSale(row) {
  if (!row || typeof row !== 'object') return null;
  return normalizeSaleRecord({
    id: row.id,
    shift: row.shift,
    time: row.time,
    items: Array.isArray(row.items) ? row.items : [],
    method: row.method,
    ref: row.ref,
    receivedNote: row.received_note,
    orderUsd: row.order_usd,
    orderVes: row.order_ves,
    amountUsd: row.amount_usd,
    amountVes: row.amount_ves,
    surplusUsd: row.surplus_usd,
    surplusVes: row.surplus_ves
  });
}

export class SupabaseRepository {
  #url;
  #key;
  #salesTable;
  #settingsTable;
  #dateProvider;

  constructor(config = DEFAULT_CONFIG, dateProvider = () => new Date()) {
    this.#url = config.url;
    this.#key = config.key;
    this.#salesTable = config.salesTable;
    this.#settingsTable = config.settingsTable;
    this.#dateProvider = dateProvider;
  }

  isConfigured() {
    return (
      typeof this.#url === 'string' &&
      this.#url.startsWith('https://') &&
      !this.#url.includes('TU-PROYECTO') &&
      typeof this.#key === 'string' &&
      this.#key.length > 10 &&
      !this.#key.includes('TU-CLAVE')
    );
  }

  #headers(extra = {}) {
    return {
      apikey: this.#key,
      Authorization: `Bearer ${this.#key}`,
      ...extra
    };
  }

  async fetchGlobalRate() {
    if (!this.isConfigured()) return null;
    const endpoint = `${this.#url}/rest/v1/${this.#settingsTable}?id=eq.global_bcv&select=bcv_rate`;
    const res = await fetch(endpoint, { headers: this.#headers() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const rate = Number(rows[0].bcv_rate);
    return Number.isFinite(rate) && rate >= 0 ? rate : null;
  }

  async saveGlobalRate(rate) {
    if (!this.isConfigured()) return false;
    const safeRate = Number(rate);
    if (!Number.isFinite(safeRate) || safeRate < 0) return false;

    const endpoint = `${this.#url}/rest/v1/${this.#settingsTable}?on_conflict=id`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: this.#headers({
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      }),
      body: JSON.stringify({
        id: 'global_bcv',
        bcv_rate: safeRate,
        updated_at: new Date().toISOString()
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return true;
  }

  async fetchShiftSales(shiftName) {
    if (!this.isConfigured()) return null;
    const today = getTodayDateStr(this.#dateProvider());
    const query = `shift=eq.${encodeURIComponent(shiftName)}&sale_date=eq.${encodeURIComponent(today)}&order=id.desc`;
    const res = await fetch(`${this.#url}/rest/v1/${this.#salesTable}?${query}`, {
      headers: this.#headers()
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    return Array.isArray(rows) ? rows.map(mapRowToSale).filter(Boolean) : [];
  }

  async fetchAllTodaySales() {
    if (!this.isConfigured()) return null;
    const today = getTodayDateStr(this.#dateProvider());
    const query = `sale_date=eq.${encodeURIComponent(today)}&order=id.desc`;
    const res = await fetch(`${this.#url}/rest/v1/${this.#salesTable}?${query}`, {
      headers: this.#headers()
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    return Array.isArray(rows) ? rows.map(mapRowToSale).filter(Boolean) : [];
  }

  async insertSale(sale) {
    if (!this.isConfigured()) return false;
    const normalized = normalizeSaleRecord(sale);
    if (!normalized) throw new Error('Registro de venta inválido');

    const payload = {
      id: normalized.id,
      shift: sanitizeText(normalized.shift, 20),
      sale_date: getTodayDateStr(this.#dateProvider()),
      time: normalized.time,
      items: [...normalized.items],
      method: normalized.method,
      ref: normalized.ref,
      received_note: normalized.receivedNote,
      order_usd: normalized.orderUsd,
      order_ves: normalized.orderVes,
      amount_usd: normalized.amountUsd,
      amount_ves: normalized.amountVes,
      surplus_usd: normalized.surplusUsd,
      surplus_ves: normalized.surplusVes
    };

    const res = await fetch(`${this.#url}/rest/v1/${this.#salesTable}`, {
      method: 'POST',
      headers: this.#headers({
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      }),
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`Error al guardar en Supabase: HTTP ${res.status}`);
    return true;
  }

  async deleteShiftSales(shiftName) {
    if (!this.isConfigured()) return false;
    const today = getTodayDateStr(this.#dateProvider());
    const query = `shift=eq.${encodeURIComponent(shiftName)}&sale_date=eq.${encodeURIComponent(today)}`;
    const res = await fetch(`${this.#url}/rest/v1/${this.#salesTable}?${query}`, {
      method: 'DELETE',
      headers: this.#headers()
    });
    if (!res.ok) throw new Error(`Error al reiniciar turno en Supabase: HTTP ${res.status}`);
    return true;
  }
}
