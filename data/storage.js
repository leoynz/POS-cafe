export const RATE_STORAGE_KEY = 'cafeteria_pos_saved_bcv_rate';

export const SHIFT_CODES = Object.freeze({
  '5456': 'Turno 1',
  '0416': 'Turno 2'
});

export const CATALOG = Object.freeze({
  Bebidas: Object.freeze([
    Object.freeze({ name: 'Café P', price: 1.25 }),
    Object.freeze({ name: 'Café M', price: 1.80 }),
    Object.freeze({ name: 'Café G', price: 2.25 }),
    Object.freeze({ name: 'moccacino', price: 3 }),
    Object.freeze({ name: 'latte vainilla', price: 3 }),
    Object.freeze({ name: 'latte canela', price: 3 }),
    Object.freeze({ name: 'Toddy Frío', price: 3.50 }),
    Object.freeze({ name: 'Toddy Caliente', price: 2.50 }),
    Object.freeze({ name: 'Té + Jugo', price: 3.50 }),
    Object.freeze({ name: 'Té caliente', price: 1.50 }),
    Object.freeze({ name: 'speed', price: 1 }),
    Object.freeze({ name: 'Gatorade', price: 2.50 }),
    Object.freeze({ name: 'Liptón', price: 2.50 }),
    Object.freeze({ name: 'Malta', price: 0.90 }),
    Object.freeze({ name: 'Soda', price: 1.50 }),
    Object.freeze({ name: 'Agua Gasificada', price: 1.90 }),
    Object.freeze({ name: 'Agua Pequeña', price: 0.90 }),
    Object.freeze({ name: 'Agua Mediana', price: 1.00 }),
    Object.freeze({ name: 'Agua Litro', price: 2.00 }),
    Object.freeze({ name: 'Jugo Juki-pak', price: 1.80 }),
    Object.freeze({ name: 'Refresco de botella', price: 1.30 }),
    Object.freeze({ name: 'Refresco de lata', price: 1.90 }),
    Object.freeze({ name: 'Pepsi 1 Litro', price: 1.50 }),
    Object.freeze({ name: 'Golden 1,5 Litro', price: 2.00 }),
    Object.freeze({ name: 'Malta de lata', price: 1.57 }),
    Object.freeze({ name: 'pepsi 2L', price: 2.07 }),
    Object.freeze({ name: 'jugo de lata', price: 1.46 })
  ]),
  Postres: Object.freeze([
    Object.freeze({ name: 'Pastelitos', price: 1.30 }),
    Object.freeze({ name: 'Polvorosas', price: 0.70 }),
    Object.freeze({ name: 'Ración de Ponque', price: 1.10 }),
    Object.freeze({ name: 'Brownie', price: 1.90 }),
    Object.freeze({ name: 'Quesillo', price: 1.97 }),
    Object.freeze({ name: 'Pingüino', price: 2.19 }),
    Object.freeze({ name: 'Donas', price: 2.00 }),
    Object.freeze({ name: 'Palmarita', price: 0.90 }),
    Object.freeze({ name: 'Melhojas', price: 2.62 }),
    Object.freeze({ name: 'Canolo', price: 2.62 })
  ])
});

const VALID_SHIFTS = new Set(['Turno 1', 'Turno 2']);
const VALID_METHODS = new Set(['Punto', 'Pago Móvil', 'Bolívares', 'Divisa']);

export function getTodayDateStr(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function sanitizeText(value, maxLength = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

export function normalizeSaleRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const id = Number(raw.id);
  const shift = VALID_SHIFTS.has(raw.shift) ? raw.shift : null;
  const method = VALID_METHODS.has(raw.method) ? raw.method : null;
  if (!Number.isFinite(id) || id <= 0 || !shift || !method) return null;

  const items = Array.isArray(raw.items)
    ? raw.items.map((item) => sanitizeText(String(item), 80)).filter(Boolean)
    : [];

  const refRaw = raw.ref ? String(raw.ref).replace(/\D/g, '').slice(0, 4) : null;
  const ref = refRaw && refRaw.length === 4 ? refRaw : null;
  const receivedNote = raw.receivedNote ? sanitizeText(String(raw.receivedNote), 60) : null;

  const toSafeNumber = (val) => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  return Object.freeze({
    id,
    shift,
    time: sanitizeText(String(raw.time || ''), 16),
    items: Object.freeze(items),
    method,
    ref,
    receivedNote,
    orderUsd: toSafeNumber(raw.orderUsd),
    orderVes: toSafeNumber(raw.orderVes),
    amountUsd: toSafeNumber(raw.amountUsd),
    amountVes: toSafeNumber(raw.amountVes),
    surplusUsd: toSafeNumber(raw.surplusUsd),
    surplusVes: toSafeNumber(raw.surplusVes)
  });
}

export class LocalStore {
  #dateProvider;

  constructor(dateProvider = () => new Date()) {
    this.#dateProvider = dateProvider;
  }

  #cacheKey(shiftName) {
    const safeShift = VALID_SHIFTS.has(shiftName) ? shiftName : 'none';
    return `cafeteria_pos_cache_${safeShift}_${getTodayDateStr(this.#dateProvider())}`;
  }

  saveSales(shiftName, salesList) {
    if (!VALID_SHIFTS.has(shiftName)) return;
    try {
      const normalized = Array.isArray(salesList)
        ? salesList.map(normalizeSaleRecord).filter(Boolean)
        : [];
      localStorage.setItem(this.#cacheKey(shiftName), JSON.stringify(normalized));
    } catch (err) {
      console.warn('No se pudo guardar caché local:', err);
    }
  }

  loadSales(shiftName) {
    if (!VALID_SHIFTS.has(shiftName)) return [];
    try {
      const raw = localStorage.getItem(this.#cacheKey(shiftName));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeSaleRecord).filter(Boolean);
    } catch (err) {
      console.warn('No se pudo leer caché local:', err);
      return [];
    }
  }

  saveRate(rate) {
    const safeRate = Number(rate);
    if (!Number.isFinite(safeRate) || safeRate < 0) return;
    try {
      localStorage.setItem(RATE_STORAGE_KEY, String(safeRate));
    } catch (err) {
      console.warn('No se pudo guardar tasa local:', err);
    }
  }

  loadRate() {
    try {
      const raw = localStorage.getItem(RATE_STORAGE_KEY);
      if (raw === null) return 0;
      const val = Number(raw);
      return Number.isFinite(val) && val >= 0 ? val : 0;
    } catch (err) {
      return 0;
    }
  }
}
