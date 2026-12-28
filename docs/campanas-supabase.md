# Campañas y comunicaciones

El panel `/admin/#campanas` guarda campañas en `landing_campaigns`. El
listado de borradores y el historial se comparten entre administradoras
activas. Cada pestaña muestra su total, independientemente del filtro por
tipo. Desde Borradores podés editar, duplicar, archivar o eliminar una
campaña. Desde Historial podés ver su contenido y vistas previas, duplicarla
como borrador, restaurarla o eliminarla. El estado «Archivada» indica que
la campaña se guardó en el historial.

El tipo sirve para organizar las campañas. Las campañas ya guardadas
pueden seguir sin clasificar. Duplicar crea un borrador con el mismo
contenido y la misma referencia de imagen en Storage.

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

La migración `20261228154306_landing_campaign_types.sql` agrega una columna
opcional con tres valores válidos y corrige la restricción que impedía
guardar una campaña sin imagen. Requiere la tabla de la PR #19.
En producción, el mismo SQL de la PR #19 figura como `20261228151057` en
Supabase y como `20261228150000` en Git. Conciliá esas versiones del
historial antes de un despliegue por CLI para evitar ejecutar dos veces
la creación de la tabla.

Aplicá las migraciones sobre una base Supabase descartable. Ejecutá
`supabase/tests/landing_campaigns.sql` y
`supabase/tests/landing_clientas.sql` con `psql -v ON_ERROR_STOP=1`, y
`node --test tests/*.test.mjs` desde la raíz.
