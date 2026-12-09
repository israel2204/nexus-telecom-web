export const services = ['Cableado estructurado', 'Redes de datos', 'Telefonía IP', 'CCTV', 'Domótica', 'Varios servicios'];
export const statuses = { pending: 'Pendiente', review: 'En revisión', sent: 'Enviada', approved: 'Aprobada', rejected: 'Rechazada' };
export const transitions = { pending: ['review'], review: ['pending', 'sent'], sent: ['approved', 'rejected'], approved: [], rejected: [] };

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function assertInput(ok, message) {
  if (!ok) throw new HttpError(422, message);
}

export function field(value, label, max, required = true) {
  assertInput(typeof value === 'string' || (!required && value == null), 'Revisa el campo «' + label + '».');
  const clean = (value ?? '').replace(/\r\n?/g, '\n').trim();
  assertInput((!required || clean.length) && clean.length <= max &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(clean), 'Revisa el campo «' + label + '».');
  return clean;
}

export function singleLine(value, label, max, required = true) {
  const clean = field(value, label, max, required);
  assertInput(!/[\t\n]/.test(clean), 'Revisa el campo «' + label + '».');
  return clean;
}

export function email(value) {
  const clean = singleLine(value, 'correo electrónico', 180).toLowerCase();
  assertInput(/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(clean), 'Escribe un correo electrónico válido.');
  return clean;
}

export function requestFields(data) {
  const name = singleLine(data.nombre, 'nombre', 100);
  const company = singleLine(data.empresa, 'empresa', 120, false);
  const address = email(data.correo);
  const phone = singleLine(data.telefono, 'teléfono', 30, false);
  const digits = phone.replace(/\D/g, '');
  assertInput(!phone || (/^\+?[\d(). -]+$/.test(phone) && digits.length >= 7 && digits.length <= 15), 'Escribe un teléfono válido.');
  assertInput(services.includes(data.servicio), 'Selecciona un servicio válido.');
  const location = singleLine(data.ubicacion, 'ubicación', 120);
  const description = field(data.detalles, 'detalles del proyecto', 2000);
  return [name, company, address, phone, data.servicio, location, description];
}

export function date(value, label) {
  assertInput(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'Revisa la fecha de ' + label + '.');
  const parsed = new Date(value + 'T00:00:00Z');
  assertInput(!Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value, 'Revisa la fecha de ' + label + '.');
  return value;
}

function scaled(value, decimals, max, label) {
  assertInput(typeof value === 'string' && /^\d{1,7}(?:\.\d{1,3})?$/.test(value), 'Revisa «' + label + '».');
  const [whole, fraction = ''] = value.split('.');
  assertInput(fraction.length <= decimals, 'Revisa los decimales de «' + label + '».');
  const number = Number(whole + fraction.padEnd(decimals, '0'));
  assertInput(number <= max, 'El valor de «' + label + '» excede el límite.');
  return number;
}

const round = (numerator, denominator) => Math.floor((numerator + denominator / 2) / denominator);

export function calculateQuote(data) {
  const issued = date(data.issued, 'emisión');
  const expires = date(data.expires, 'vencimiento');
  assertInput(expires >= issued, 'El vencimiento debe ser igual o posterior a la emisión.');
  assertInput(Array.isArray(data.items) && data.items.length >= 1 && data.items.length <= 25, 'Agrega entre 1 y 25 conceptos.');
  const items = data.items.map((item) => {
    assertInput(item && typeof item === 'object', 'Revisa los conceptos.');
    const description = field(item.description, 'descripción del concepto', 180);
    const quantity = scaled(item.quantity, 3, 1_000_000, 'cantidad');
    const unit = scaled(item.unit, 2, 100_000_000, 'precio unitario');
    assertInput(quantity > 0, 'La cantidad debe ser mayor que cero.');
    return { description, quantity, unit, amount: round(quantity * unit, 1000) };
  });
  const discount = scaled(data.discount, 2, 10000, 'descuento');
  const tax = scaled(data.tax, 2, 10000, 'impuesto');
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const discount_total = round(subtotal * discount, 10000);
  const tax_total = round((subtotal - discount_total) * tax, 10000);
  return {
    issued, expires, items, discount, tax, subtotal, discount_total, tax_total,
    total: subtotal - discount_total + tax_total,
    terms: field(data.terms, 'condiciones comerciales', 1000, false),
    notes: field(data.notes, 'observaciones de la cotización', 1000, false)
  };
}
