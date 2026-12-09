import { assertInput, calculateQuote, date, field, HttpError, services, statuses, transitions } from './validation.js';

export async function listRequests(db, params) {
  const filters = [];
  const values = [];
  const search = field(params.get('q'), 'búsqueda', 100, false);
  const service = params.get('service');
  const status = params.get('status');
  const from = params.get('from');
  const to = params.get('to');
  if (search) {
    filters.push('(instr(lower(name), lower(?)) > 0 OR instr(lower(company), lower(?)) > 0 OR instr(lower(id), lower(?)) > 0)');
    values.push(search, search, search);
  }
  if (service) {
    assertInput(services.includes(service), 'Selecciona un servicio válido.');
    filters.push('service = ?');
    values.push(service);
  }
  if (status) {
    assertInput(Object.hasOwn(statuses, status), 'Selecciona un estado válido.');
    filters.push('status = ?');
    values.push(status);
  }
  if (from) {
    filters.push('created_at >= ?');
    values.push(date(from, 'inicio') + 'T05:00:00.000Z');
  }
  if (to) {
    const lastDay = date(to, 'fin');
    const end = new Date(lastDay + 'T05:00:00Z');
    end.setUTCDate(end.getUTCDate() + 1);
    filters.push('created_at < ?');
    values.push(end.toISOString());
  }
  assertInput(!from || !to || from <= to, 'Revisa el intervalo de fechas.');
  const rawPage = params.get('page') || '1';
  assertInput(/^\d{1,6}$/.test(rawPage) && Number(rawPage) > 0, 'Página inválida.');
  const page = Number(rawPage);
  const where = filters.length ? ' WHERE ' + filters.join(' AND ') : '';
  const [counts, matched, list] = await db.batch([
    db.prepare('SELECT status, count(*) AS count FROM requests GROUP BY status'),
    db.prepare('SELECT count(*) AS count FROM requests' + where).bind(...values),
    db.prepare('SELECT id, name, company, service, status, created_at FROM requests' + where +
      ' ORDER BY created_at DESC, id DESC LIMIT 25 OFFSET ?').bind(...values, (page - 1) * 25)
  ]);
  const stats = Object.fromEntries(Object.keys(statuses).map((key) => [key, 0]));
  let total = 0;
  for (const row of counts.results) {
    stats[row.status] = row.count;
    total += row.count;
  }
  return { stats, total, requests: list.results, matched: matched.results[0].count, page, statuses, services };
}

export async function detail(db, id) {
  const [requests, quotes, history] = await db.batch([
    db.prepare(`SELECT id, created_at, name, company, email, phone, service, location, description,
      status, version FROM requests WHERE id = ?`).bind(id),
    db.prepare('SELECT * FROM quotes WHERE request_id = ?').bind(id),
    db.prepare('SELECT at, actor, action, detail FROM history WHERE request_id = ? ORDER BY id DESC').bind(id)
  ]);
  const request = requests.results[0];
  if (!request) throw new HttpError(404, 'Solicitud no encontrada.');
  const quote = quotes.results[0];
  if (quote) quote.items = JSON.parse(quote.items);
  return { request, quote: quote || null, history: history.results, transitions: transitions[request.status], statuses };
}

function checkVersion(data, request) {
  if (data.version !== request.version) throw new HttpError(409, 'Otro cambio actualizó la solicitud. Vuelve a abrirla.');
}

export async function updateRequest(db, id, data, actor) {
  const { request, quote } = await detail(db, id);
  checkVersion(data, request);
  const status = data.status;
  const note = field(data.note, 'observación interna', 2000, false);
  assertInput(status === request.status || transitions[request.status].includes(status), 'El cambio de estado no está disponible.');
  assertInput(status !== 'sent' || request.status === 'sent' || quote, 'Guarda una cotización antes de marcarla como enviada.');
  assertInput(status !== request.status || note, 'Selecciona un nuevo estado o escribe una observación.');
  const now = new Date().toISOString();
  const statements = [];
  if (note) statements.push(db.prepare(`INSERT INTO history(request_id, at, actor, action, detail)
    SELECT id, ?, ?, 'note', ? FROM requests WHERE id = ? AND version = ?`).bind(now, actor, note, id, request.version));
  statements.push(db.prepare(`UPDATE requests SET status = ?, changed_by = ?, changed_at = ?, version = version + 1
    WHERE id = ? AND version = ?`).bind(status, actor, now, id, request.version));
  const results = await db.batch(statements);
  if (!results.at(-1).meta.changes) throw new HttpError(409, 'Otro cambio actualizó la solicitud. Vuelve a abrirla.');
  return detail(db, id);
}

export async function saveQuote(db, id, data, actor) {
  const { request } = await detail(db, id);
  checkVersion(data, request);
  assertInput(['pending', 'review'].includes(request.status), 'La cotización ya enviada está cerrada a cambios.');
  const quote = calculateQuote(data);
  const number = 'COT-' + id.slice(4);
  const now = new Date().toISOString();
  const results = await db.batch([
    db.prepare(`INSERT INTO quotes(request_id, number, issued, expires, terms, notes, items, discount, tax,
      subtotal, discount_total, tax_total, total, changed_at, changed_by)
      SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM requests
      WHERE id = ? AND version = ? AND status IN ('pending', 'review')
      ON CONFLICT(request_id) DO UPDATE SET issued = excluded.issued, expires = excluded.expires,
      terms = excluded.terms, notes = excluded.notes, items = excluded.items, discount = excluded.discount,
      tax = excluded.tax, subtotal = excluded.subtotal, discount_total = excluded.discount_total,
      tax_total = excluded.tax_total, total = excluded.total, changed_at = excluded.changed_at,
      changed_by = excluded.changed_by`).bind(number, quote.issued, quote.expires, quote.terms, quote.notes,
      JSON.stringify(quote.items), quote.discount, quote.tax, quote.subtotal, quote.discount_total,
      quote.tax_total, quote.total, now, actor, id, request.version),
    db.prepare(`UPDATE requests SET version = version + 1 WHERE id = ? AND version = ?
      AND status IN ('pending', 'review')`).bind(id, request.version)
  ]);
  if (!results[0].meta.changes) throw new HttpError(409, 'Otro cambio actualizó la solicitud. Vuelve a abrirla.');
  return detail(db, id);
}
