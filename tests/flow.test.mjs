import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { calculateQuote } from '../server/validation.js';
import { passwordHash, randomHex } from '../server/auth.js';
import { handler } from '../server/http.js';
import { quotePdf } from '../server/pdf.js';
import { createApp, openDb } from '../scripts/local.mjs';

const draft = {
  issued: '2026-12-08', expires: '2026-12-23',
  discount: '12.50', tax: '7.00', terms: 'Vigencia según fecha indicada.',
  notes: 'Precios en dólares estadounidenses.',
  items: [{ description: 'Certificación de enlace', quantity: '2.5', unit: '19.99' }]
};
const client = {
  submissionKey: randomHex(16), nombre: 'Cliente de prueba', empresa: 'Ejemplo', correo: 'cliente@example.com',
  telefono: '+507 6000-1000', servicio: 'Cableado estructurado',
  ubicacion: 'Ciudad de Panamá', detalles: 'Instalar dos puntos de red.'
};

test('Redondeo monetario por partida, descuento e impuesto y límites', () => {
  const quote = calculateQuote(draft);
  assert.deepEqual([quote.subtotal, quote.discount_total, quote.tax_total, quote.total], [4998, 625, 306, 4679]);
  assert.equal(calculateQuote({ ...draft, discount: '100' }).total, 0);
  assert.throws(() => calculateQuote({ ...draft, tax: '100.01' }), { status: 422 });
  assert.throws(() => calculateQuote({ ...draft, expires: '2026-02-30' }), { status: 422 });
  assert.throws(() => calculateQuote({ ...draft, items: [{ ...draft.items[0], unit: '1.001' }] }), { status: 422 });
});

test('PDF multipágina con referencias válidas y texto en español', () => {
  const quote = { ...calculateQuote({ ...draft, items: Array.from({ length: 25 }, () => ({
    description: 'Instalación y certificación '.repeat(6), quantity: '1', unit: '2.99'
  })) }), number: 'COT-2026-AAAAAAAAAAAAAAAA' };
  const document = new TextDecoder().decode(quotePdf({ name: 'José', company: '', email: 'j@example.com',
    phone: '60001000', location: 'Panamá' }, quote));
  assert.match(document, /^%PDF-1.4/);
  assert.match(document, /\/Count [2-9]/);
  assert.match(document, /<4a6f73e9>/);
  const start = Number(document.match(/startxref\n(\d+)/)[1]);
  assert.equal(document.slice(start, start + 4), 'xref');
  for (const [index, entry] of [...document.matchAll(/^(\d{10}) 00000 n /gm)].entries()) {
    assert.ok(document.startsWith((index + 1) + ' 0 obj', Number(entry[1])));
  }
});

test('Configuración remota exige Turnstile y rechaza la configuración local en Pages', async () => {
  const url = 'https://nexus-telecom-web.pages.dev/api/quote-config';
  assert.equal((await handler({ request: new Request(url), env: {} })).status, 503);
  assert.equal((await handler({ request: new Request(url), env: { NEXUS_LOCAL: '1' } })).status, 503);
  const configured = await handler({
    request: new Request(url), env: { TURNSTILE_SITE_KEY: 'test-public', TURNSTILE_SECRET: 'test-private' }
  });
  assert.deepEqual(await configured.json(), { siteKey: 'test-public' });
});

test('Flujo del manejador HTTP con SQLite persistente y control de acceso', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'nexus-tests-'));
  const file = join(folder, 'db.sqlite');
  let db = openDb(file);
  const base = 'http://127.0.0.1:8788';
  let cookie;
  const salt = randomHex(16);
  const password = randomHex(24);
  const address = 'admin@example.com';
  const administrator = { email: address, salt, hash: await passwordHash(password, salt) };
  const config = { ADMIN_ACCOUNTS: JSON.stringify([administrator]) };

  function close() {
    db?.close();
    db = null;
  }
  t.after(async () => { close(); await rm(folder, { recursive: true, force: true }); });
  function call(path, method = 'GET', data, credential, origin = base) {
    const headers = credential ? { Cookie: credential } : {};
    const options = { method, headers };
    if (data !== undefined) {
      Object.assign(headers, { Origin: origin, 'Content-Type': 'application/json' });
      options.body = JSON.stringify(data);
    }
    return handler({ request: new Request(base + path, options), env: { ...config, NEXUS_LOCAL: '1', DB: db } });
  }

  assert.match(await (await call('/admin')).text(), /Acceso al panel/);
  assert.equal((await call('/api/admin/requests')).status, 401);
  assert.equal((await call('/api/requests')).status, 404);
  assert.equal((await call('/api/requests', 'POST', client, null, 'https://other.example')).status, 403);
  assert.equal((await call('/api/requests', 'POST', { ...client, detalles: '  ' })).status, 422);
  assert.equal((await call('/api/requests', 'POST', { ...client, website: 'autofill' })).status, 422);
  assert.equal((await call('/api/requests', 'POST', { ...client, detalles: 'x'.repeat(40000) })).status, 413);
  const created = await call('/api/requests', 'POST', client);
  assert.equal(created.status, 201);
  const receipt = await created.json();
  assert.deepEqual(Object.keys(receipt).sort(), ['createdAt', 'id']);
  assert.match(receipt.id, /^SOL-\d{4}-[A-F0-9]{16}$/);
  const retry = await call('/api/requests', 'POST', client);
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), receipt);
  assert.equal((await call('/api/requests', 'POST', { ...client, empresa: 'Otra empresa' })).status, 409);
  const path = '/api/admin/requests/' + receipt.id;
  assert.equal((await call(path + '/pdf')).status, 401);
  assert.equal((await call('/api/admin/login', 'POST', { email: address, password: randomHex(24) })).status, 401);
  const login = await call('/api/admin/login', 'POST', { email: address, password });
  assert.equal(login.status, 200);
  const header = login.headers.get('set-cookie');
  assert.match(header, /HttpOnly; SameSite=Strict/);
  cookie = header.split(';')[0];
  assert.match(await (await call('/admin', 'GET', undefined, cookie)).text(), /Gestión de cotizaciones/);
  const list = await (await call('/api/admin/requests?q=cliente&status=pending', 'GET', undefined, cookie)).json();
  assert.equal(list.total, 1);
  assert.equal(list.stats.pending, 1);
  assert.equal(list.requests[0].id, receipt.id);
  const day = new Date(Date.parse(receipt.createdAt) - 5 * 3600000).toISOString().slice(0, 10);
  assert.equal((await (await call('/api/admin/requests?service=CCTV', 'GET', undefined, cookie)).json()).matched, 0);
  assert.equal((await (await call('/api/admin/requests?from=' + day + '&to=' + day, 'GET', undefined, cookie)).json()).matched, 1);

  const privateNote = 'Confirmar visita técnica.';
  const change = await call(path, 'PATCH', { status: 'review', note: privateNote, version: 0 }, cookie);
  assert.equal(change.status, 200);
  assert.equal((await change.json()).history[1].detail, privateNote);
  assert.equal((await call(path, 'PATCH', { status: 'sent', version: 1 }, cookie)).status, 422);
  assert.equal((await call(path, 'PATCH', { status: 'review', note: 'Obsoleta', version: 0 }, cookie)).status, 409);
  assert.equal((await call(path + '/quote', 'PUT', { ...draft, version: 1 })).status, 401);
  const concurrent = await Promise.all([
    call(path + '/quote', 'PUT', { ...draft, total: 1, version: 1 }, cookie),
    call(path + '/quote', 'PUT', { ...draft, total: 1, version: 1 }, cookie)
  ]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
  assert.equal((await concurrent.find((response) => response.ok).json()).quote.total, 4679);
  const pdf = await call(path + '/pdf', 'GET', undefined, cookie);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), /^attachment; filename="COT-/);
  assert.match(await pdf.text(), /^%PDF-1.4/);
  assert.equal((await call(path, 'PATCH', { status: 'sent', version: 2 }, cookie)).status, 200);
  assert.equal((await call(path + '/quote', 'PUT', { ...draft, version: 3 }, cookie)).status, 422);
  const approved = await call(path, 'PATCH', { status: 'approved', version: 3 }, cookie);
  assert.equal((await approved.json()).request.status, 'approved');
  const stats = await (await call('/api/admin/requests', 'GET', undefined, cookie)).json();
  assert.equal(stats.stats.approved, 1);
  assert.equal(stats.stats.sent, 0);

  close();
  db = openDb(file);
  const persisted = await (await call(path, 'GET', undefined, cookie)).json();
  assert.equal(persisted.quote.total, 4679);
  assert.equal(persisted.request.status, 'approved');
  assert.equal(persisted.history.length, 6);
  assert.equal((await call('/api/admin/logout', 'POST', {}, cookie, 'https://other.example')).status, 403);
  assert.equal((await call('/api/admin/logout', 'POST', {}, cookie)).status, 200);
  assert.equal((await call(path, 'GET', undefined, cookie)).status, 401);
  for (let attempt = 0; attempt < 8; attempt++) {
    assert.equal((await call('/api/admin/login', 'POST', { email: address, password: randomHex(24) })).status, 401);
  }
  assert.equal((await call('/api/admin/login', 'POST', { email: address, password })).status, 429);
});

test('Adaptador local sirve recursos originales, panel y API', async () => {
  const db = openDb(':memory:');
  try {
    const server = createApp(db, {});
    async function dispatch(url, { method = 'GET', headers = {}, body = '', host = '127.0.0.1:8788' } = {}) {
      const input = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
        url, method, headers: { host, ...headers }
      });
      return new Promise((resolve) => {
        let status;
        let responseHeaders;
        server.emit('request', input, {
          socket: { localPort: 8788 },
          writeHead(code, values) { status = code; responseHeaders = values; return this; },
          end(output) { resolve({ status, headers: responseHeaders, body: output?.toString() }); }
        });
      });
    }
    const home = await dispatch('/');
    assert.equal(home.status, 200);
    assert.equal(home.headers['Content-Type'], 'text/html; charset=utf-8');
    for (const id of ['inicio', 'servicios', 'proyecto', 'cotizar']) assert.ok(home.body.includes('id="' + id + '"'));
    assert.match(home.body, /Revisar solicitud/);
    assert.equal((await dispatch('/estilos.css')).status, 200);
    assert.equal((await dispatch('/cotizar.js')).status, 200);
    assert.equal((await dispatch('/assets/admin.js')).status, 200);
    assert.equal((await dispatch('/assets/admin.css')).status, 200);
    assert.equal((await dispatch('/server/auth.js')).status, 404);
    assert.equal((await dispatch('/.dev.vars')).status, 404);
    assert.equal((await dispatch('/', { host: 'untrusted.example' })).status, 400);
    assert.match((await dispatch('/admin')).body, /Acceso al panel/);
    const submission = await dispatch('/api/requests', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:8788', 'content-type': 'application/json' },
      body: JSON.stringify({ ...client, telefono: '' })
    });
    assert.equal(submission.status, 201);
  } finally { db.close(); }
});

test('Turnstile en producción comprueba hostname, acción y éxito del proveedor', async (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const hostname = 'nexus-telecom-web.pages.dev';
  const origin = 'https://' + hostname;
  const env = { DB: db, TURNSTILE_SECRET: 'fake-secret', TURNSTILE_SITE_KEY: 'fake-public' };
  let proof = { success: true, action: 'quote_request', hostname: 'wrong.example' };
  const verify = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /challenges.cloudflare.com/);
    assert.equal(options.body.get('response'), 'token-ficticio');
    return Response.json(proof);
  });
  const makeRequest = () => handler({ request: new Request(origin + '/api/requests', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ ...client, turnstile: 'token-ficticio' })
  }), env });
  assert.equal((await makeRequest()).status, 422);
  proof = { success: true, action: 'wrong_action', hostname };
  assert.equal((await makeRequest()).status, 422);
  proof = { success: false, action: 'quote_request', hostname };
  assert.equal((await makeRequest()).status, 422);
  proof = { success: true, action: 'quote_request', hostname };
  assert.equal((await makeRequest()).status, 201);
  assert.equal(verify.mock.callCount(), 4);
});
