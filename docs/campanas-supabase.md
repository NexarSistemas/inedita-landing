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
   archivada. El historial muestra el último resultado por destinataria.
   «Aceptado por Resend» significa que Resend recibió la solicitud. La
   entrega y los rebotes se verifican en Resend con el ID que muestra el panel.

La Edge Function `send-campaign-email` verifica la sesión, la membresía
activa y el borrador guardado con las políticas RLS existentes. Antes de
llamar a Resend, vuelve a verificar la revisión de la campaña, la dirección
confirmada y el consentimiento de correo vigente en Clientas. El envío usa
`INÉDITA San Juan <novedades@ineditasanjuan.com.ar>` y dirige las respuestas
a `ineditasanjuan@gmail.com`. Resend recibe un mensaje individual mediante
su API global y usa la región configurada en el dominio emisor
(`sa-east-1`).

Procesá las solicitudes de baja que lleguen a Gmail desde **Clientas**,
desactivando el consentimiento de correo en la ficha antes del próximo
envío. Cada mensaje incluye una forma de solicitar la baja por correo.
Procesá también los rebotes definitivos y las quejas que requieran exclusión
en Supabase, además de las supresiones que aplique Resend.

La tabla `landing_campaign_email_deliveries` conserva el resultado por
ficha y evita duplicados por ficha y dirección dentro de una campaña.
Solo la función escribe los intentos. La acción «Reintentar envío» se
habilita tras un resultado explícitamente reintentable y vuelve a
comprobar el consentimiento. Si el resultado queda pendiente o sin
confirmación, buscá el intento en Resend con el identificador
`campaign_attempt` del historial antes de cualquier decisión operativa.
La función bloquea reenvíos de intentos sin confirmación.

## Configuración y primer envío controlado

1. Usá un proyecto Supabase de pruebas con datos ficticios y aplicá las
   migraciones, incluida `landing_campaign_email_deliveries`.
2. Creá una clave de Resend con permiso de envío para el dominio verificado.
   Desde **Edge Functions → Secrets** del proyecto de pruebas, guardala
   como `RESEND_API_KEY`. Supabase inyecta sus propias credenciales de
   servicio en la función.
3. Desplegá `send-campaign-email` con la verificación JWT habilitada
   (`supabase functions deploy send-campaign-email --project-ref <ref-de-pruebas>`).
   Apuntá una copia del admin al proyecto de pruebas y usá una cuenta
   administrativa activa.
4. Registrá una ficha de prueba con una casilla que controles y
   consentimiento explícito de correo. Creá un borrador identificado como
   prueba. Seleccioná únicamente esa ficha, confirmá el envío una vez y
   comprobá el historial, la recepción, el remitente y el Reply-To.
5. Volvé a abrir el mismo borrador y seleccioná la misma ficha para
   comprobar que no ofrece otro envío. Verificá también que una ficha de
   prueba dada de baja no se pueda seleccionar para una campaña solo de
   correo.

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
`supabase/tests/landing_clientas.sql` y
`supabase/tests/landing_campaign_email_deliveries.sql` con `psql -v ON_ERROR_STOP=1`, y
`node --test tests/*.test.mjs` desde la raíz.
