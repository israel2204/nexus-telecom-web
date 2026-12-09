const login = `
<section class="panel login-panel" aria-labelledby="login-title">
  <h1 id="login-title">Acceso al panel</h1>
  <form id="login">
    <label>Correo electrónico<input name="email" type="email" autocomplete="username" maxlength="180" required></label>
    <label>Contraseña<input name="password" type="password" autocomplete="current-password" maxlength="48" required></label>
    <button class="button" type="submit">Iniciar sesión</button>
  </form>
</section>`;

const dashboard = `
<section id="dashboard" aria-labelledby="dashboard-title">
  <div class="heading"><div><h1 id="dashboard-title" tabindex="-1">Gestión de cotizaciones</h1><p id="account"></p></div></div>
  <dl id="stats" class="stats" aria-label="Resumen de solicitudes"></dl>
  <section class="panel" aria-labelledby="requests-title">
    <h2 id="requests-title">Solicitudes recibidas</h2>
    <form id="filters" class="filters">
      <label>Cliente o número<input name="q" type="search" maxlength="100" placeholder="Buscar solicitud"></label>
      <label>Servicio<select name="service"><option value="">Todos</option></select></label>
      <label>Estado<select name="status"><option value="">Todos</option></select></label>
      <label>Desde<input name="from" type="date"></label>
      <label>Hasta<input name="to" type="date"></label>
      <button class="button button-small" type="submit">Filtrar</button>
      <button id="clear" class="button button-small outline" type="button">Limpiar</button>
    </form>
    <div class="table-scroll" tabindex="0" role="region" aria-label="Listado de solicitudes">
      <table><thead><tr><th scope="col">Solicitud</th><th scope="col">Cliente</th><th scope="col">Servicio</th><th scope="col">Fecha</th><th scope="col">Estado</th></tr></thead><tbody id="requests"></tbody></table>
    </div>
    <p id="empty" hidden>No hay solicitudes para estos filtros.</p>
    <div id="pagination" class="actions" hidden>
      <button id="previous" class="button button-small outline" type="button">Anterior</button>
      <span id="page"></span>
      <button id="next" class="button button-small outline" type="button">Siguiente</button>
    </div>
  </section>
</section>
<section id="detail" hidden aria-labelledby="detail-title"></section>
<template id="detail-template">
  <button id="back" class="button button-small outline" type="button">Volver a solicitudes</button>
  <div class="heading"><div><h1 id="detail-title" tabindex="-1"></h1><p id="detail-id"></p></div><span id="detail-badge" class="badge"></span></div>
  <div class="detail-grid">
    <section class="panel"><h2>Datos del cliente</h2><dl id="client-info" class="client-info"></dl></section>
    <section class="panel"><h2>Seguimiento interno</h2>
      <form id="followup">
        <label>Estado<select name="status"></select></label>
        <label>Observación interna<textarea name="note" maxlength="2000" rows="3"></textarea></label>
        <button class="button" type="submit">Guardar seguimiento</button>
      </form>
      <h3>Historial</h3><ol id="history" class="history"></ol>
    </section>
  </div>
  <section class="panel quote-panel">
    <div class="heading"><div><h2>Cotización comercial</h2><p id="quote-number"></p></div><a id="pdf" class="button button-small outline" hidden>Descargar PDF</a></div>
    <p id="quote-lock" hidden>La cotización se cerró al marcarla como enviada.</p>
    <form id="quote">
      <fieldset>
        <legend>Datos de la cotización</legend>
        <div class="fields">
          <label>Emisión<input type="date" name="issued" required></label>
          <label>Vencimiento<input type="date" name="expires" required></label>
          <label>Descuento (%)<input type="number" name="discount" min="0" max="100" step="0.01" required value="0"></label>
          <label>Impuesto (%)<input type="number" name="tax" min="0" max="100" step="0.01" required value="0"></label>
        </div>
        <div id="items"></div>
        <button id="add-item" class="button button-small outline" type="button">Agregar concepto</button>
        <div class="fields commercial">
          <label>Condiciones comerciales<textarea name="terms" maxlength="1000" rows="3"></textarea></label>
          <label>Observaciones para el cliente<textarea name="notes" maxlength="1000" rows="3"></textarea></label>
        </div>
        <button class="button" type="submit">Guardar cotización</button>
      </fieldset>
      <dl id="totals" class="totals" aria-label="Totales guardados"></dl>
    </form>
  </section>
</template>
<template id="item-template">
  <div class="item">
    <label>Descripción del concepto<input name="description" maxlength="180" required></label>
    <label>Cantidad<input name="quantity" type="number" min="0.001" max="1000" step="0.001" required value="1"></label>
    <label>Precio unitario (USD)<input name="unit" type="number" min="0" max="1000000" step="0.01" required></label>
    <button class="button button-small outline remove-item" type="button">Quitar</button>
  </div>
</template>`;

export function adminPage(authenticated) {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Cotizaciones | Nexus Telecom Ingeniería</title>
  <link rel="stylesheet" href="/estilos.css">
  <link rel="stylesheet" href="/assets/admin.css">
  <script src="/assets/admin.js" defer></script>
</head>
<body class="admin">
  <a class="skip" href="#content">Saltar al contenido</a>
  <header class="site-header"><div class="wrap header-inner">
    <a class="brand" href="/">
      <span class="brand-mark" aria-hidden="true">N</span>
      <span>Nexus Telecom<small>Ingeniería, S.A.</small></span>
    </a>
    ${authenticated ? '<button class="button button-small" id="logout" type="button">Cerrar sesión</button>' : '<a href="/">Volver al sitio</a>'}
  </div></header>
  <main class="wrap admin-main" id="content">
    <p id="message" class="message" role="status" tabindex="-1" hidden></p>
    ${authenticated ? dashboard : login}
  </main>
</body></html>`;
}
