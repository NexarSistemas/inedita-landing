# Campañas y comunicaciones

El panel `/admin/#campanas` guarda campañas en `landing_campaigns`. El
listado de borradores y el historial se comparten entre administradoras
activas. Para conservar una campaña en el historial, guardala como archivada.
Podés volver a abrirla, devolverla a borradores o eliminarla. El historial
muestra campañas archivadas y sus datos guardados.

«Usar título, descripción e imagen» copia el texto de la promoción en la
campaña y reutiliza su ruta de Storage. Editar la promoción posteriormente
no cambia el título ni el texto de la campaña. Si se elimina la promoción,
la campaña conserva el contenido importado y su referencia a la imagen.
No se borran los objetos al editar o eliminar campañas o promociones para
preservar las referencias compartidas.

El bucket existente `landing-images` admite JPG, PNG y WebP hasta 5 MiB.
Las imágenes que subís en Campañas se guardan bajo `campaigns/`. Usá solo
material apto para difusión pública, porque la URL de la imagen está
disponible desde la carga, incluso en borradores.

## Preparar un contacto

La búsqueda devuelve hasta 25 fichas. Al seleccionar una clienta, el panel
consulta el consentimiento vigente en cada canal seleccionado. Para copiar
el mensaje, descargar la imagen o abrir el chat de WhatsApp, vuelve a
consultar la ficha. Si cambió el permiso o el teléfono, volvé a seleccionar
la clienta y revisá el destino. Los teléfonos para `wa.me` requieren un
prefijo internacional explícito, por ejemplo `+54`. Actualizá los números
ambiguos en Clientas con el procedimiento de autorización existente.

En WhatsApp, revisá el chat, adjuntá la imagen si corresponde y confirmá
el envío desde la aplicación. Las campañas no guardan una copia de las
fichas de clientas ni registran envíos.

## Integración de correo pendiente

El editor, la vista previa y los campos de correo están en
[`admin/admin-campaigns.js`](../admin/admin-campaigns.js),
[`admin/campaign-data.js`](../admin/campaign-data.js) y
[`landing_campaigns`](../supabase/migrations/20261228150000_landing_campaigns.sql).
En una etapa posterior, una función de servidor podrá leer una campaña,
validar la membresía administrativa y consultar el consentimiento de correo
vigente antes de preparar cada envío con Resend. Quedan pendientes el DNS y
la verificación del remitente de INÉDITA, el enlace de baja, las supresiones
y el registro idempotente de envíos. El editor de esta etapa solo previsualiza
y guarda el contenido.

## Validación local

Aplicá la migración sobre una base Supabase descartable con las migraciones
previas. Ejecutá `supabase/tests/landing_campaigns.sql` y
`supabase/tests/landing_clientas.sql` con `psql -v ON_ERROR_STOP=1`, y
`node --test tests/*.test.mjs` desde la raíz.
