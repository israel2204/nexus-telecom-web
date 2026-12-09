import { HttpError, assertInput, requestFields } from './validation.js';
import { limit, randomHex, session, signIn, signOut } from './auth.js';
import { detail, listRequests, saveQuote, updateRequest } from './data.js';
import { quotePdf } from './pdf.js';
import { adminPage } from './page.js';

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};

function response(body, status = 200, extra = {}) {
  return Response.json(body, { status, headers: { ...headers, ...extra } });
}

async function json(request, url) {
  if (request.headers.get('origin') !== url.origin) {
    throw new HttpError(403, 'Envía el formulario desde este sitio.');
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, 'Se esperaba una solicitud en formato JSON.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'El cuerpo de la solicitud está vacío.');
  const max = 32768;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > max) {
        reader.cancel().catch(() => {});
        throw new HttpError(413, 'La solicitud excede el tamaño permitido.');
      }
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('Expected object');
    return data;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'El cuerpo de la solicitud es inválido.');
  }
}

function localMode(env, url) {
  return env.NEXUS_LOCAL === '1' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

async function verifyTurnstile(data, env, url) {
  if (localMode(env, url)) return;
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) {
    throw new HttpError(503, 'El formulario está temporalmente fuera de servicio.');
  }
  const token = data.turnstile;
  assertInput(typeof token === 'string' && token.length > 0 && token.length <= 2048, 'Completa la comprobación de seguridad.');
  const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
    signal: AbortSignal.timeout(6000)
  });
  if (!result.ok) throw new HttpError(503, 'La comprobación de seguridad no está disponible.');
  const proof = await result.json();
  assertInput(proof.success && proof.action === 'quote_request' && proof.hostname === url.hostname,
    'La comprobación de seguridad venció o fue rechazada. Intenta de nuevo.');
}

async function receiveRequest(request, env, url) {
  const data = await json(request, url);
  const fields = requestFields(data);
  assertInput(!data.website, 'No se pudo enviar la solicitud.');
  assertInput(typeof data.submissionKey === 'string' && /^[a-f0-9]{32}$/.test(data.submissionKey),
    'Vuelve a revisar la solicitud antes de enviarla.');
  await limit(request, env, 'requests', 12);
  const find = () => env.DB.prepare(`SELECT id AS id, created_at AS createdAt, name, company, email, phone,
    service, location, description FROM requests WHERE submission_key = ?`).bind(data.submissionKey).first();
  const receipt = (stored) => {
    const keys = ['name', 'company', 'email', 'phone', 'service', 'location', 'description'];
    if (!keys.every((key, index) => stored[key] === fields[index])) {
      throw new HttpError(409, 'Los datos cambiaron. Vuelve a revisar la solicitud.');
    }
    return response({ id: stored.id, createdAt: stored.createdAt });
  };
  const existing = await find();
  if (existing) return receipt(existing);
  await verifyTurnstile(data, env, url);
  const createdAt = new Date().toISOString();
  const id = 'SOL-' + createdAt.slice(0, 4) + '-' + randomHex(8).toUpperCase();
  const inserted = await env.DB.prepare(`INSERT INTO requests(id, submission_key, created_at, name, company, email,
    phone, service, location, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(submission_key) DO NOTHING`).bind(id, data.submissionKey, createdAt, ...fields).run();
  if (!inserted.meta.changes) return receipt(await find());
  return response({ id, createdAt }, 201);
}

export async function handler({ request, env }) {
  const url = new URL(request.url);
  const method = request.method;
  const path = url.pathname.replace(/\/$/, '');
  try {
    if (env.NEXUS_LOCAL === '1' && !localMode(env, url)) {
      throw new HttpError(503, 'La configuración local solo funciona en localhost.');
    }
    if (path === '/api/quote-config' && method === 'GET') {
      if (!localMode(env, url) && (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET)) {
        throw new HttpError(503, 'El formulario está temporalmente fuera de servicio.');
      }
      return response({ siteKey: localMode(env, url) ? null : env.TURNSTILE_SITE_KEY });
    }
    if (path === '/admin' && method === 'GET') {
      const current = await session(request, env);
      return new Response(adminPage(Boolean(current)), {
        headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
    if (path === '/api/requests' && method === 'POST') {
      return await receiveRequest(request, env, url);
    }
    if (path === '/api/admin/login' && method === 'POST') {
      const data = await json(request, url);
      await limit(request, env, 'login', 10);
      const result = await signIn(data, request, env);
      return response({ email: result.email }, 200, { 'Set-Cookie': result.cookie });
    }

    if (!path.startsWith('/api/admin/')) throw new HttpError(404, 'Página no encontrada.');
    const current = await session(request, env);
    if (!current) throw new HttpError(401, 'Inicia sesión para continuar.');
    if (path === '/api/admin/logout' && method === 'POST') {
      await json(request, url);
      return response({}, 200, { 'Set-Cookie': await signOut(env, current) });
    }
    if (path === '/api/admin/requests' && method === 'GET') {
      return response({ ...await listRequests(env.DB, url.searchParams), email: current.email });
    }
    const route = path.match(/^\/api\/admin\/requests\/(SOL-\d{4}-[A-F0-9]{16})(?:\/(quote|pdf))?$/);
    if (!route) throw new HttpError(404, 'Página no encontrada.');
    const [, id, action] = route;
    if (!action && method === 'GET') return response(await detail(env.DB, id));
    if (!action && method === 'PATCH') return response(await updateRequest(env.DB, id, await json(request, url), current.email));
    if (action === 'quote' && method === 'PUT') return response(await saveQuote(env.DB, id, await json(request, url), current.email));
    if (action === 'pdf' && method === 'GET') {
      const { request: record, quote } = await detail(env.DB, id);
      if (!quote) throw new HttpError(404, 'Guarda una cotización para descargar el PDF.');
      return new Response(quotePdf(record, quote), {
        headers: { ...headers, 'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="' + quote.number + '.pdf"' }
      });
    }
    throw new HttpError(405, 'Método no permitido.');
  } catch (error) {
    if (error instanceof HttpError) return response({ error: error.message }, error.status);
    console.error('Nexus request failed', method, error?.name);
    return response({ error: 'El servicio no pudo completar la operación. Intenta nuevamente.' }, 503);
  }
}
