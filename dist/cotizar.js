"use strict";

function formatearSolicitud(datos) {
  const valor = (campo) => datos.get(campo).trim();
  const empresa = valor("empresa");
  const telefono = valor("telefono");
  return [
    "Solicitud de cotización | Nexus Telecom Ingeniería",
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
  const resultado = document.querySelector("#resultado");
  const solicitud = document.querySelector("#solicitud");
  const estado = document.querySelector("#estado");

  function invalidarVistaPrevia() {
    resultado.hidden = true;
    solicitud.value = "";
    estado.textContent = "";
  }

  formulario.addEventListener("input", () => {
    detalles.setCustomValidity("");
    invalidarVistaPrevia();
  });

  for (const enlace of document.querySelectorAll("[data-servicio]")) {
    enlace.addEventListener("click", () => {
      servicio.value = enlace.dataset.servicio;
      invalidarVistaPrevia();
      requestAnimationFrame(() => ubicacion.focus());
    });
  }

  formulario.addEventListener("submit", (evento) => {
    evento.preventDefault();
    if (detalles.value.trim() === "") {
      detalles.setCustomValidity("Describe brevemente tu proyecto.");
      detalles.reportValidity();
      return;
    }

    solicitud.value = formatearSolicitud(new FormData(formulario));
    resultado.hidden = false;
    solicitud.focus();
  });

  document.querySelector("#editar").addEventListener("click", () => {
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

if (typeof document !== "undefined") activarCotizador();
