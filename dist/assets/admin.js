"use strict";

const select = (selector) => document.querySelector(selector);
const message = select('#message');
const dateTime = new Intl.DateTimeFormat('es-PA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Panama' });
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents) => currency.format(cents / 100);
const apiRoot = '/api/admin';
let requestView = 0;
let listView = 0;

function node(tag, value) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  return element;
}

function notify(text = '', error = false) {
  message.hidden = !text;
  message.classList.toggle('error', error);
  message.textContent = text;
  if (text) message.focus();
}

async function api(path, method = 'GET', data) {
  const response = await fetch(apiRoot + path, {
    method,
    ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  });
  const result = await response.json();
  if (response.status === 401 && path !== '/login') {
    location.replace('/admin');
    throw new Error('La sesión venció.');
  }
  if (!response.ok) throw new Error(result.error);
  return result;
}

function submit(form, action) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.submitter || form.querySelector('button[type=submit]');
    if (button.disabled) return;
    button.disabled = true;
    try {
      notify();
      await action(Object.fromEntries(new FormData(form)));
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
}

function pair(label, value) {
  const group = node('div');
  group.append(node('dt', label), node('dd', value));
  return group;
}

function badge(element, state, labels) {
  element.className = 'badge';
  element.dataset.state = state;
  element.textContent = labels[state];
  return element;
}

function option(value, label) {
  return new Option(label, value);
}

function renderList(result) {
  select('#account').textContent = result.email;
  select('#stats').replaceChildren(
    pair('Total de solicitudes', result.total),
    ...Object.entries(result.statuses).map(([state, label]) => pair(label, result.stats[state]))
  );
  if (select('#filters').elements.service.options.length === 1) {
    select('#filters').elements.service.append(...result.services.map((service) => option(service, service)));
    select('#filters').elements.status.append(...Object.entries(result.statuses).map(([key, label]) => option(key, label)));
  }
  const rows = result.requests.map((record) => {
    const row = node('tr');
    const ref = node('button', record.id);
    ref.type = 'button';
    ref.className = 'row-link';
    ref.addEventListener('click', () => openRequest(record.id));
    const id = node('td');
    const state = node('td');
    id.append(ref);
    state.append(badge(node('span'), record.status, result.statuses));
    row.append(id, node('td', record.name + (record.company ? ' · ' + record.company : '')),
      node('td', record.service), node('td', dateTime.format(new Date(record.created_at))), state);
    return row;
  });
  select('#requests').replaceChildren(...rows);
  select('#empty').hidden = rows.length > 0;
  const pages = Math.max(1, Math.ceil(result.matched / 25));
  select('#pagination').hidden = pages < 2;
  select('#page').textContent = 'Página ' + result.page + ' de ' + pages;
  select('#previous').disabled = result.page <= 1;
  select('#next').disabled = result.page >= pages;
  select('#previous').onclick = () => loadRequests(result.page - 1);
  select('#next').onclick = () => loadRequests(result.page + 1);
}

async function loadRequests(page = 1) {
  const view = ++listView;
  try {
    const filters = new URLSearchParams(new FormData(select('#filters')));
    filters.set('page', page);
    const result = await api('/requests?' + filters);
    if (view === listView) renderList(result);
  } catch (error) {
    if (view === listView) notify(error.message, true);
  }
}

async function openRequest(id) {
  const view = ++requestView;
  try {
    notify();
    const detail = await api('/requests/' + id);
    if (view === requestView) renderDetail(detail);
  } catch (error) {
    if (view === requestView) notify(error.message, true);
  }
}

function renderDetail(data) {
  const { request, quote, history, statuses, transitions } = data;
  const path = '/requests/' + request.id;
  const detail = select('#detail');
  detail.replaceChildren(select('#detail-template').content.cloneNode(true));
  detail.hidden = false;
  select('#dashboard').hidden = true;
  select('#detail-title').textContent = request.name;
  select('#detail-id').textContent = request.id + ' · ' + dateTime.format(new Date(request.created_at));
  badge(select('#detail-badge'), request.status, statuses);
  select('#detail-title').focus();
  select('#back').addEventListener('click', () => {
    ++requestView;
    detail.hidden = true;
    detail.replaceChildren();
    select('#dashboard').hidden = false;
    notify();
    select('#dashboard-title').focus();
    loadRequests();
  });
  for (const [label, value] of [
    ['Empresa', request.company || '—'], ['Correo', request.email], ['Teléfono', request.phone],
    ['Servicio', request.service], ['Ubicación', request.location], ['Descripción', request.description]
  ]) select('#client-info').append(node('dt', label), node('dd', value));

  const actions = { created: 'Solicitud recibida', status: 'Estado actualizado', note: 'Observación interna',
    quote: 'Cotización creada', quote_update: 'Cotización editada' };
  for (const entry of history) {
    const value = entry.action === 'status' ? statuses[entry.detail] : entry.detail;
    const entryNode = node('li', actions[entry.action] + (value ? ' · ' + value : ''));
    entryNode.append(node('small', dateTime.format(new Date(entry.at)) + ' · ' + entry.actor));
    select('#history').append(entryNode);
  }

  const followup = select('#followup');
  followup.elements.status.append(...[request.status, ...transitions]
    .filter((status) => status !== 'sent' || quote)
    .map((status) => option(status, statuses[status])));
  submit(followup, async (fields) => {
    const view = requestView;
    const result = await api(path, 'PATCH', { ...fields, version: request.version });
    if (view !== requestView) return;
    renderDetail(result);
    notify('Seguimiento guardado.');
  });

  renderQuote(request, quote, path);
}

function renderQuote(request, quote, path) {
  const form = select('#quote');
  const items = select('#items');
  const add = select('#add-item');
  const locked = !['pending', 'review'].includes(request.status);
  const now = new Date();
  const today = (day) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Panama' }).format(day);
  form.elements.issued.value = quote?.issued || today(now);
  form.elements.expires.value = quote?.expires || today(new Date(now.getTime() + 15 * 86400000));
  form.elements.discount.value = quote ? quote.discount / 100 : 0;
  form.elements.tax.value = quote ? quote.tax / 100 : 0;
  form.elements.terms.value = quote?.terms || '';
  form.elements.notes.value = quote?.notes || '';
  form.querySelector('fieldset').disabled = locked;
  form.querySelector('button[type=submit]').hidden = locked;
  add.hidden = locked;
  select('#quote-lock').hidden = !locked;
  select('#quote-number').textContent = quote?.number || 'Guarda la cotización para obtener su número y PDF.';

  function updateItems() {
    const rows = [...items.children];
    add.disabled = rows.length >= 25;
    for (const row of rows) row.querySelector('.remove-item').disabled = rows.length === 1;
  }

  function addItem(item, focus = false) {
    if (items.children.length >= 25) return;
    const row = select('#item-template').content.firstElementChild.cloneNode(true);
    const description = row.querySelector('[name=description]');
    const remove = row.querySelector('.remove-item');
    remove.hidden = locked;
    if (item) {
      description.value = item.description;
      row.querySelector('[name=quantity]').value = item.quantity / 1000;
      row.querySelector('[name=unit]').value = item.unit / 100;
      const amount = node('output', 'Subtotal guardado ' + money(item.amount));
      row.append(amount);
    }
    remove.addEventListener('click', () => {
      row.remove();
      updateItems();
      add.focus();
    });
    items.append(row);
    updateItems();
    if (focus) description.focus();
  }
  if (quote) {
    for (const item of quote.items) addItem(item);
    const pdf = select('#pdf');
    pdf.href = apiRoot + path + '/pdf';
    pdf.hidden = false;
    select('#totals').replaceChildren(...[
      ['Subtotal', quote.subtotal], ['Descuento', quote.discount_total], ['Impuesto', quote.tax_total], ['Total USD', quote.total]
    ].map(([label, value]) => pair(label, money(value))));
  } else {
    addItem();
  }
  add.addEventListener('click', () => addItem(null, true));
  submit(form, async (fields) => {
    const view = requestView;
    const concepts = [...items.children].map((row) => Object.fromEntries(
      [...row.querySelectorAll('input')].map((input) => [input.name, input.value])
    ));
    const result = await api(path + '/quote', 'PUT', { ...fields, items: concepts, version: request.version });
    if (view !== requestView) return;
    renderDetail(result);
    notify('Cotización guardada.');
  });
}

if (select('#login')) {
  submit(select('#login'), async (fields) => {
    await api('/login', 'POST', fields);
    location.replace('/admin');
  });
} else {
  submit(select('#filters'), () => loadRequests());
  select('#clear').addEventListener('click', () => {
    select('#filters').reset();
    notify();
    loadRequests();
  });
  select('#logout').addEventListener('click', async () => {
    try {
      await api('/logout', 'POST', {});
      location.replace('/admin');
    } catch (error) {
      notify(error.message, true);
    }
  });
  loadRequests();
}
