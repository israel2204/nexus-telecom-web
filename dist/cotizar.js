"use strict";

function formatearSolicitud(datos, recibo) {
  const valor = (campo) => datos.get(campo).trim();
  const empresa = valor("empresa");
  const telefono = valor("telefono");
  return [
    "Solicitud de cotización | Nexus Telecom Ingeniería",
    ...(recibo ? [recibo.id, new Date(recibo.createdAt).toLocaleString("es-PA", { timeZone: "America/Panama" })] : []),
    "",
    `Nombre: ${valor("nombre")}`,
    `Correo: ${valor("correo")}`,
    ...(empresa ? [`Empresa: ${empresa}`] : []),
    ...(telefono ? [`Teléfono: ${telefono}`] : []),
    `Servicio: ${valor("servicio")}`,
    `Ubicación: ${valor("ubicacion")}`,
    "",
    "Detalles del proyecto",
    valor("detalles"),
  ].join("\n");
}

function activarCotizador() {
  const formulario = document.querySelector("#formulario");
  const servicio = formulario.elements.namedItem("servicio");
  const detalles = formulario.elements.namedItem("detalles");
  const ubicacion = formulario.elements.namedItem("ubicacion");
  const telefono = formulario.elements.namedItem("telefono");
  const resultado = document.querySelector("#resultado");
  const solicitud = document.querySelector("#solicitud");
  const estado = document.querySelector("#estado");
  const enviar = document.querySelector("#enviar");
  const editar = document.querySelector("#editar");
  const proteccion = document.querySelector("#turnstile");
  let widget = null;
  let configuracion;
  let envioActivo = false;
  let claveEnvio = null;

  async function iniciarProteccion() {
    const respuesta = await fetch("/api/quote-config");
    if (!respuesta.ok) throw new Error("El envío está temporalmente fuera de servicio.");
    const { siteKey } = await respuesta.json();
    if (!siteKey) return;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=nexusTurnstileLoaded";
      function fallarCarga() {
        clearTimeout(limite);
        delete window.nexusTurnstileLoaded;
        script.remove();
        reject(new Error("No se pudo cargar la comprobación de seguridad."));
      }
      const limite = setTimeout(fallarCarga, 12000);
      window.nexusTurnstileLoaded = () => {
        clearTimeout(limite);
        delete window.nexusTurnstileLoaded;
        resolve();
      };
      script.onerror = fallarCarga;
      document.head.append(script);
    });
    widget = window.turnstile.render(proteccion, {
      sitekey: siteKey, action: "quote_request", size: "flexible"
    });
  }

  function prepararProteccion() {
    configuracion ??= iniciarProteccion().catch((error) => {
      configuracion = null;
      if (!resultado.hidden) estado.textContent = error.message;
      return false;
    });
    return configuracion;
  }

  function invalidarVistaPrevia() {
    claveEnvio = null;
    resultado.hidden = true;
    solicitud.value = "";
    estado.textContent = "";
  }

  formulario.addEventListener("input", () => {
    detalles.setCustomValidity("");
    telefono.setCustomValidity("");
    invalidarVistaPrevia();
  });

  for (const enlace of document.querySelectorAll("[data-servicio]")) {
    enlace.addEventListener("click", () => {
      if (envioActivo) return;
      servicio.value = enlace.dataset.servicio;
      invalidarVistaPrevia();
      requestAnimationFrame(() => ubicacion.focus());
    });
  }

  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    if (envioActivo) return;
    if (!detalles.value.trim()) {
      detalles.setCustomValidity("Describe brevemente tu proyecto.");
      detalles.reportValidity();
      return;
    }
    const numero = telefono.value.trim();
    const digitos = numero.replace(/\D/g, "");
    if (numero && (!/^\+?[\d(). -]+$/.test(numero) || digitos.length < 7 || digitos.length > 15)) {
      telefono.setCustomValidity("Escribe un teléfono con entre 7 y 15 dígitos.");
      telefono.reportValidity();
      return;
    }
    solicitud.value = formatearSolicitud(new FormData(formulario));
    resultado.hidden = false;
    enviar.hidden = editar.hidden = proteccion.hidden = false;
    estado.textContent = "";
    solicitud.focus();
    prepararProteccion();
  });

  enviar.addEventListener("click", async () => {
    if (envioActivo || !formulario.reportValidity()) return;
    const datos = new FormData(formulario);
    const controls = [...formulario.querySelectorAll("fieldset, button")].filter((control) => !control.disabled);
    envioActivo = true;
    controls.forEach((control) => { control.disabled = true; });
    estado.textContent = "Enviando solicitud…";
    try {
      if (await prepararProteccion() === false) return;
      const turnstile = widget === null ? null : window.turnstile.getResponse(widget);
      if (widget !== null && !turnstile) throw new Error("Completa la comprobación de seguridad e intenta de nuevo.");
      claveEnvio ??= crypto.randomUUID().replaceAll("-", "");
      const respuesta = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...Object.fromEntries(datos), turnstile, submissionKey: claveEnvio })
      });
      const recibo = await respuesta.json();
      if (!respuesta.ok) throw new Error(recibo.error);
      solicitud.value = formatearSolicitud(datos, recibo);
      formulario.reset();
      claveEnvio = null;
      enviar.hidden = editar.hidden = proteccion.hidden = true;
      estado.textContent = "Solicitud recibida. Tu referencia es " + recibo.id + ".";
      estado.focus();
    } catch (error) {
      estado.textContent = error instanceof TypeError ? "Verifica tu conexión e intenta de nuevo." : error.message;
    } finally {
      if (widget !== null && window.turnstile.getResponse(widget)) window.turnstile.reset(widget);
      controls.forEach((control) => { control.disabled = false; });
      envioActivo = false;
    }
  });

  editar.addEventListener("click", () => {
    invalidarVistaPrevia();
    detalles.focus();
  });

  document.querySelector("#copiar").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(solicitud.value);
      estado.textContent = "Solicitud copiada.";
    } catch {
      solicitud.focus();
      solicitud.select();
      estado.textContent = "Texto seleccionado. Pulsa Ctrl+C o ⌘+C para copiarlo.";
    }
  });

  document.querySelector("#descargar").addEventListener("click", () => {
    const archivo = new Blob([solicitud.value], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(archivo);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = "solicitud-nexus-telecom.txt";
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

activarCotizador();
