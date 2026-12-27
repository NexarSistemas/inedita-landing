# Gestión de clientas

En `/admin/#clientas`, una cuenta con membresía administrativa activa puede
dar altas, editar datos de contacto, dar de baja de novedades, buscar y eliminar
fichas. El botón **Exportar resultados a CSV** descarga las coincidencias de la
búsqueda desde el navegador. El archivo contiene datos personales. Guardalo en un
lugar con acceso restringido y eliminalo cuando deje de ser necesario.

La fecha de alta la asigna PostgreSQL. Las altas manuales empiezan sin
suscripción. La casilla de comunicaciones de `/#registro` es voluntaria y
aparece desmarcada. Cuando se marca, la base registra fecha, origen
(`landing`) y versión del texto mostrado. Una baja conserva esta evidencia
mientras la ficha exista. Cambiar el correo elimina la evidencia asociada a la
dirección anterior e inhabilita la suscripción. Una eliminación confirmada borra
definitivamente la ficha y su evidencia.

## Auditoría de base

Se revisó `main` en `9b17a3b`. El historial remoto del proyecto existente
`inedita-landing` confirmó los ocho identificadores locales hasta
`20261225120000_landing_novedades`. La tabla de Instagram y sus políticas RLS
también existen. Su entrada remota figura como `20261225132232_landing_instagram`,
mientras que Git contiene `20261225131440_landing_instagram.sql`. Antes de
cualquier despliegue, el responsable técnico debe comparar el SQL aplicado con
el archivo y reconciliar el historial por separado. Un `db push` general podría
intentar reaplicar la migración de Instagram.

## Habilitación de producción

1. Ensayar [la migración de Clientas](../supabase/migrations/20261227165427_landing_clientas.sql)
   y [las pruebas SQL](../supabase/tests/landing_clientas.sql) en un entorno
   descartable con las migraciones existentes. Revisar los permisos de la Data
   API, los avisos de seguridad y el historial antes de autorizar la migración
   incremental en el proyecto existente.
2. Crear un widget administrado de Cloudflare Turnstile con los nombres de host
   permitidos. Configurar `TURNSTILE_SECRET_KEY` y
   `CUSTOMER_SIGNUP_ORIGINS` en los secretos de la Edge Function
   `landing-register-customer`. La lista acepta orígenes HTTPS exactos,
   separados por comas, sin rutas ni barra final. La función usa
   `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` del entorno de Edge Functions.
   Mantener ambas claves privadas (Turnstile y Supabase) fuera del frontend y
   rotarlas según el procedimiento de cada proveedor.
3. Verificar que la función pública use `verify_jwt = false`, según
   [su configuración](../supabase/config.toml). La autorización de escritura
   depende de la verificación de Turnstile en servidor y de una RPC con
   ejecución concedida exclusivamente a `service_role`. Comprobar el
   preflight CORS, el origen permitido, la acción y el hostname del widget,
   la repetición de tokens, el límite y las respuestas con el proyecto de
   prueba antes de publicar el formulario.
4. Configurar solo la **clave pública del widget** en
   `customerSignupSiteKey` de [admin/config.js](../admin/config.js). Validar
   el aviso de privacidad, el canal de bajas y rectificaciones, la retención
   de datos y el tratamiento de datos por Turnstile antes de habilitarlo.
   Si el sitio usa CSP, permitir el script y el iframe de
   `https://challenges.cloudflare.com` y la conexión al proyecto Supabase.
   Retirar la clave pública del widget deshabilita el formulario en la
   interfaz. Para suspender también el acceso directo, retirar el origen
   permitido o deshabilitar la Edge Function.

La tabla tiene RLS. El rol anónimo carece de acceso directo y la búsqueda
respeta la misma RLS que el panel. El registro público tiene un límite global
de 120 intentos con CAPTCHA válido por hora UTC, incluso para duplicados.
El cupo compartido puede bloquear temporalmente altas legítimas si se agota.
Monitorear respuestas 429 antes de ajustar el cupo o añadir protección
adicional en el punto de entrada.

El correo es único después de normalizarlo. La respuesta pública es idéntica
para altas nuevas y duplicadas. Un duplicado conserva los datos y el
consentimiento existentes, incluso si la nueva solicitud marca la casilla.
Para una ficha existente sin suscripción, habilitar la adhesión en la segunda
fase mediante un flujo de verificación de titularidad. El registro actual
documenta la selección de la casilla, sin validar quién controla el buzón.

## Resend en una segunda PR

Una Edge Function autenticada y autorizada deberá seleccionar únicamente
`landing_customers.subscribed = true` con evidencia de consentimiento
vigente. La segunda PR deberá conceder el permiso de lectura mínimo a su
función de envío. Para habilitar un envío, validar primero el control del buzón y
volver a verificar la suscripción y las supresiones antes de cada entrega.
Guardar `RESEND_API_KEY` como secreto de Supabase, configurar un dominio
remitente verificado y reutilizar el control de administradores del proyecto
para cualquier operación iniciada desde el panel.

La segunda fase debe incluir bajas por enlace, el tratamiento de rebotes y
reclamos mediante webhooks verificados, idempotencia, límites de envío y
pruebas con el modo de prueba del proveedor. Evitar guardar datos de clientas
en logs o respuestas de funciones. El esquema de Clientas aporta el filtro y
la evidencia de consentimiento que necesitará ese flujo.

[Supabase Edge Functions](https://supabase.com/docs/guides/functions) ·
[Turnstile Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) ·
[Resend con Supabase Edge Functions](https://resend.com/docs/send-with-supabase-edge-functions)
