# Nexus Telecom Ingeniería, S.A.

Sitio universitario de Redes Informáticas de la Universidad Tecnológica de Panamá. Integrantes del grupo 8: Israel González, Adrien Cubilla y Arik Shee.

## Ejecutar localmente

Instala la versión LTS de Node.js. Se admite 22.16 o posterior en la rama 22, y desde 23.11 en las ramas nuevas. El servidor local escucha solo en `127.0.0.1` y usa SQLite en `.local/nexus.sqlite`. El mismo código de negocio se ejecuta en Pages Functions con D1. La ejecución local y las pruebas funcionan con módulos integrados de Node.js.

Desde la raíz del proyecto, ejecuta `node Configurar-local.mjs admin@example.com` para crear tu cuenta de prueba. El comando crea `.dev.vars` y muestra la contraseña. Si el archivo existe, conserva la cuenta configurada. Si olvidaste tu contraseña, detén el servidor, renombra el archivo y genera una cuenta nueva. La carpeta `.local` conserva las solicitudes y cotizaciones.

Inicia con `npm.cmd start` en Windows o `npm start` en macOS y Linux.

- Sitio público en [127.0.0.1:8788](http://127.0.0.1:8788).
- Panel en [127.0.0.1:8788/admin](http://127.0.0.1:8788/admin).
- Las pruebas se ejecutan en otra terminal con `npm.cmd test` en Windows o `npm test` en macOS y Linux.
- La guía del ZIP contiene una demostración completa.

## Usar el panel

1. Abre el sitio, completa el formulario, revisa la vista previa y selecciona **Enviar solicitud**. Guarda el número `SOL-…`. Puedes copiar el texto o descargarlo.
2. Inicia sesión en `/admin`. Busca por número, cliente o empresa. Puedes filtrar por servicio, estado y fecha de recepción en hora de Panamá.
3. Abre la solicitud, cámbiala a **En revisión** y registra una observación interna si corresponde. Los cambios se agregan al historial con autor y fecha.
4. En **Cotización comercial**, agrega los conceptos, cantidades y precios unitarios en USD. Indica el porcentaje de descuento e impuesto cuando aplique. Tras guardar podrás descargar el PDF numerado.
5. Comparte tú mismo el PDF con el cliente. Después marca la solicitud como **Enviada** y, al recibir respuesta, como **Aprobada** o **Rechazada**. El PDF y los importes se conservan en el servidor. El envío se registra manualmente.

Se admite una cotización por solicitud. Puede editarse antes de marcarse como enviada. El servidor redondea cada partida a centavos, calcula el descuento sobre el subtotal y aplica el impuesto sobre la base descontada. El 0 % inicial debe ajustarse según corresponda. El PDF usa la información comercial incluida en el sitio. Admite el conjunto de caracteres de Europa occidental, incluidos los acentos en español.

## Arquitectura

- `dist/` mantiene el sitio estático. El formulario añade envío y confirmación sin perder vista previa, edición, copia ni descarga de texto.
- `functions/` define las rutas de Pages. `server/` contiene validación, autenticación, operaciones de datos y generación de PDF.
- `migrations/` contiene el esquema SQLite/D1 para solicitudes, cotizaciones, historial, sesiones y límites de envío.
- `scripts/local.mjs` conecta el servidor de Node.js al mismo código de negocio y a SQLite en disco.
- `tests/` verifica cálculos, PDF y flujo del servidor incluyendo persistencia y autorización.

## Aplicar los cambios a GitHub

Los archivos originales corresponden al ZIP oficial de [main, revisión 396025c](https://github.com/israel2204/nexus-telecom-web/commit/396025c1d96478e10281b74ca8f993e1896f3160). El historial local se inició desde esa copia de archivos. Para mantener el historial de GitHub, usa `integracion-github/gestion-cotizaciones.patch` en un clon del repositorio original.

```powershell
git clone https://github.com/israel2204/nexus-telecom-web.git
cd nexus-telecom-web
git switch -c gestion-cotizaciones
git apply --check RUTA_AL_PARCHE
git apply --index RUTA_AL_PARCHE
npm.cmd test
git commit -m "Integra gestion de solicitudes y cotizaciones"
```

## Preparar Cloudflare Preview

Pages, D1 y Turnstile ofrecen modalidad gratuita. El proyecto puede conservar el subdominio `nexus-telecom-web.pages.dev`. La separación de bases y secretos por entorno evita que las pruebas usen datos de producción.

1. En la cuenta de Cloudflare que administra el sitio, verifica que el proyecto esté conectado al repositorio correcto, use `main` como rama de producción y publique `dist`. El sitio es estático y no necesita comando de compilación. Mantén el directorio raíz del repositorio como raíz del proyecto para que Pages detecte `functions/`.
2. Crea una base D1 de prueba, por ejemplo `nexus-cotizaciones-preview`, en el plan gratuito. Aplica la migración desde la raíz del repositorio, después de iniciar sesión en Wrangler con la cuenta de Cloudflare que administra el proyecto.

   ```powershell
   npx.cmd wrangler d1 execute nexus-cotizaciones-preview --remote --file migrations/0001_cotizaciones.sql
   ```

3. En **Workers & Pages → nexus-telecom-web → Settings**, selecciona **Preview**. Añade el binding D1 `DB` a la base de prueba. Configura `ADMIN_ACCOUNTS` como secreto cifrado para las cuentas autorizadas a probar la aplicación.
4. Crea un widget gratuito de Turnstile para el hostname de la URL de prueba que utilizarás. En Preview añade la clave pública `TURNSTILE_SITE_KEY` y el secreto cifrado `TURNSTILE_SECRET`. Usa el alias de la rama que indique Cloudflare. La API comprueba el hostname exacto de la página. La variable `NEXUS_LOCAL` solo se usa en desarrollo local.
5. Confirma que los despliegues de Preview incluyen `gestion-cotizaciones` y sube esa rama cuando el entorno de prueba esté configurado. Si Cloudflare ya generó una vista previa antes de añadir los bindings, vuelve a desplegar esa revisión de Preview.
6. En el alias de Preview, verifica la navegación pública, una solicitud válida con Turnstile, un inicio de sesión, un cambio de estado, una cotización con impuesto y descuento, la descarga del PDF y el cierre de sesión. Repite desde móvil y verifica que la API privada responda 401 sin sesión. Usa datos ficticios.
7. Con aprobación de Israel, prepara la base D1, bindings, secretos y hostname de Turnstile **de producción**. Después fusiona la rama con `main` y repite la verificación sobre el subdominio existente.

Referencias oficiales de Cloudflare. [Integración Git](https://developers.cloudflare.com/pages/configuration/git-integration/) · [Preview](https://developers.cloudflare.com/pages/configuration/preview-deployments/) · [Bindings de Pages](https://developers.cloudflare.com/pages/functions/bindings/) · [Precios de D1](https://developers.cloudflare.com/d1/platform/pricing/) · [Validación de Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

## Seguridad y verificación

- Consultas parametrizadas y validación por tipo, longitud, servicio, fechas, cantidades, precios y porcentajes. El servidor calcula y guarda los importes. El panel inserta texto recibido con `textContent`.
- Cookies de sesión `HttpOnly` y `SameSite=Strict`, además de `Secure` en Pages. Se guardan hashes de los tokens, con vencimiento de ocho horas. Rotar la cuenta invalida sus sesiones. El panel y sus datos se envían con `Cache-Control: no-store`.
- Se valida el origen de las escrituras y se exige JSON. Los endpoints privados incluyen el listado, el detalle, las modificaciones y el PDF.
- Protección con Turnstile validado en servidor, señuelo de spam, cuotas por IP, límite de tamaño y reintentos idempotentes. Turnstile se omite en el servidor local enlazado a la interfaz de bucle local. Las pruebas automatizadas simulan la respuesta del proveedor.
- Se ejecutaron seis pruebas de Node.js contra el manejador compartido, el adaptador local y SQLite real. También se renderizó un PDF de prueba para revisar su composición. Cubren la validación pública, estados, autorización, origen, registro e historial, reintentos, conflicto de ediciones, conservación de los datos al cerrar y reabrir la base, límites, cálculos y PDF multipágina.
- El navegador pudo comprobar la publicación existente. El entorno de ejecución bloqueó la conexión HTTP de bucle local y la descarga de Playwright CLI y Wrangler desde npm. Quedan pendientes las pruebas de navegación de la aplicación nueva, el diseño móvil y la verificación de Pages, Turnstile y D1 en Preview.
