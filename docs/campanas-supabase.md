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
el envío desde la aplicación.

## Enviar un correo

1. Guardá la campaña como borrador con el canal Correo electrónico
   habilitado. Volvé a abrirla y seleccioná una destinataria.
2. Revisá la vista previa y la dirección de la ficha. Elegí «Enviar correo»
   y confirmá el título y el correo en el diálogo.
3. Consultá «Historial de envíos por correo» en el borrador o la campaña
   archivada. El historial muestra el último resultado por destinataria,
   el ID de Resend y la baja asociada al intento, cuando corresponda.
   Resend informa la entrega, los rebotes, las demoras, las quejas, los
   fallos y las supresiones mediante el webhook.

`send-campaign-email` verifica la sesión, la membresía activa y el
borrador con las políticas RLS existentes. Antes del envío vuelve a
consultar la revisión del borrador, la dirección, la autorización de correo
y la supresión técnica. El envío usa
`INÉDITA San Juan <novedades@ineditasanjuan.com.ar>` y dirige las respuestas
a `ineditasanjuan@gmail.com`. Resend usa la región del dominio emisor
(`sa-east-1`).

### Bajas y supresiones

El enlace del mensaje abre la confirmación de baja en `/baja/`. La interfaz
de baja del cliente de correo puede enviar un POST sin sesión mediante
`List-Unsubscribe` y `List-Unsubscribe-Post`. Abrir el enlace solo muestra
la confirmación. Los tokens firmados vencen a los 365 días. Si un enlace
venció, la destinataria puede pedir la baja respondiendo al correo.
La baja registra fecha, origen
e intento en el historial de consentimiento y desactiva el permiso de
correo para la dirección y la autorización con las que se envió. Si la
clienta otorgó un permiso nuevo, necesitás un enlace asociado a ese permiso
para retirarlo. Las solicitudes que lleguen por respuesta al correo se
pueden registrar desde **Clientas**.

Los rebotes confirmados como permanentes, las quejas y las supresiones
de Resend bloquean esa dirección en futuras campañas. En **Clientas**
se muestra tanto el estado del permiso como la baja o la supresión.
Una demora, un fallo de envío o un rebote sin clasificación permanente
por sí solo no bloquea la dirección. La autorización expresa de correo
se registra mediante el procedimiento existente.

`landing_campaign_email_deliveries` conserva el resultado por ficha y
evita duplicados por ficha y dirección dentro de la campaña. «Reintentar
envío» aparece tras un resultado explícitamente reintentable y vuelve a
comprobar elegibilidad. Si el resultado queda pendiente o sin confirmación,
buscá el intento en Resend por `campaign_attempt`. La función bloquea los
reenvíos en esos estados. Un evento con el ID correspondiente se aplica
al guardar la respuesta de Resend. Si se perdió la respuesta, un evento que
traiga la etiqueta de intento y la dirección coincidente puede confirmar
el envío automáticamente.

La última comprobación ocurre justo antes de llamar a Resend. Una baja o
supresión que llega cuando esa solicitud ya está en curso surte efecto en
envíos posteriores. Los mensajes previos al despliegue conservan el enlace
de baja por correo con el que fueron entregados.

## Configuración y primer envío controlado

1. Aplicá las migraciones en un proyecto Supabase descartable con datos
   ficticios. La nueva migración es
   `20261229010000_landing_resend_events_and_unsubscribe.sql`.
2. En **Edge Functions → Secrets**, configurá `RESEND_API_KEY` con la clave
   de envío para el dominio verificado, `EMAIL_UNSUBSCRIBE_SECRET` con 32
   bytes aleatorios en Base64 (por ejemplo, `openssl rand -base64 32`) y
   `EMAIL_UNSUBSCRIBE_PAGE_URL` con la URL HTTPS de `/baja/` del mismo sitio
   estático que aloja el panel. En pruebas, publicá una copia de `/baja/`
   y apuntá su `admin/config.js` al Supabase de pruebas. Conservá la clave de
   baja entre despliegues para que los enlaces emitidos sigan funcionando.
3. Configurá en Resend un webhook HTTPS en
   `https://<ref>.supabase.co/functions/v1/resend-webhook` con los eventos
   `email.delivered`, `email.bounced`, `email.complained`, `email.suppressed`,
   `email.failed` y `email.delivery_delayed`. Guardá el secreto de firma
   `whsec_…` del webhook como `RESEND_WEBHOOK_SECRET` en Supabase.
4. Desplegá `resend-webhook` y `send-campaign-email` usando la configuración
   de JWT de `supabase/config.toml`. Solo `resend-webhook` tiene la
   verificación JWT desactivada. La ruta raíz comprueba la firma Svix sobre
   el cuerpo original y verifica la marca de tiempo. El POST
   `/resend-webhook/unsubscribe` verifica el token individual. Supabase
   inyecta las credenciales de servicio en ambas funciones.
   [Contrato de Resend](https://resend.com/docs/dashboard/webhooks/verify-webhooks-requests)
   · [Configuración de Supabase](https://supabase.com/docs/guides/functions/function-configuration)
5. Con una cuenta administrativa de pruebas, una ficha ficticia y una
   casilla que controles o los destinos de prueba de Resend, verificá la
   entrega, los eventos y los reintentos del webhook. En el mensaje de
   prueba revisá que ambos encabezados de baja estén cubiertos por DKIM
   y que el cliente de correo pueda usar la baja en un clic. Probá también
   el enlace del cuerpo. Confirmá en el panel que la baja bloquea nuevos
   envíos y que los rebotes definitivos y las quejas suprimen la dirección.

## Validación local

La migración `20261228154306_landing_campaign_types.sql` agrega una columna
opcional con tres valores válidos y corrige la restricción que impedía
guardar una campaña sin imagen. Requiere la tabla de la PR #19.
En producción, el mismo SQL de la PR #19 figura como `20261228151057` en
Supabase y como `20261228150000` en Git. Conciliá esas versiones del
historial antes de un despliegue por CLI para evitar ejecutar dos veces
la creación de la tabla.

Aplicá las migraciones sobre una base Supabase descartable. Ejecutá
`supabase/tests/landing_campaigns.sql`,
`supabase/tests/landing_clientas.sql`,
`supabase/tests/landing_campaign_email_deliveries.sql` y
`supabase/tests/landing_resend_events_and_unsubscribe.sql` con `psql -v ON_ERROR_STOP=1`, y
`node --test tests/*.test.mjs` desde la raíz.
