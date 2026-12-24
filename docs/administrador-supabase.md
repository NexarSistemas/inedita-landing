# Administrador de INÉDITA · fase 1

La migración crea cuatro tablas vacías, las políticas y el bucket `landing-images`. El proyecto previsto es `voacuvlwbblgavtwytze`. Esta fase prepara el esquema en Git. Para una futura puesta en marcha, revisar primero el historial de migraciones y los objetos existentes en el entorno de destino. El repositorio de la landing no contiene las migraciones de Fidelización. Una colisión de nombres o del bucket aborta la transacción en lugar de reemplazar objetos.

## Acceso y configuración

- `anon` y usuarios autenticados sin acceso administrativo leen sólo registros publicados y activos. En promociones se exige además `starts_at <= ahora < ends_at` para los límites informados. Las fechas son `timestamptz`. Usar `sort_order, id` para ordenar promociones y productos.
- Administradores activos pueden leer y editar los tres recursos, incluidos borradores y pausados. La condición se consulta en la base en cada nueva sentencia. Los roles de la API carecen de permisos sobre `landing_admin_users`. El rol propietario de base es la vía operativa para gestionar la lista.
- Las claves iniciales son `hero_title`, `hero_description`, `location_address`, `location_note` y `shipping_note`. Guardar texto plano y renderizarlo como texto en el futuro panel. Para sumar claves, versionar la restricción.
- Los productos aceptan HTTPS bajo un subdominio de `mitiendanube.com`. Antes de admitir un dominio personalizado, verificar que sea de la tienda y ampliar la lista mediante otra migración. `image_path` es la ruta relativa dentro del bucket y no establece una relación con Storage.
- Para la futura conexión, comprobar que `public` esté expuesto en Data API y mantener `landing_private` fuera de los esquemas expuestos. Usar una clave publicable y la sesión del usuario. La migración define grants por tabla y usa los grants de Storage que Supabase ya administra.
- Storage admite `image/jpeg`, `image/png` y `image/webp` según el tipo MIME y limita cada archivo a 5 MiB (5.242.880 bytes). La descarga por URL pública está disponible desde la carga, aunque la fila que referencia la imagen sea un borrador. Subir únicamente imágenes aptas para difusión pública. El límite MIME no sustituye una inspección del contenido. La política de este bucket permite listar y editar objetos a administradores activos. Las guardas de escritura se limitan al bucket de esta fase.

## Alta y baja administrativas

Crear o invitar la cuenta desde Auth con el flujo normal del proyecto. Verificar la identidad y copiar su UUID desde Auth. Ejecutar con el rol propietario, sustituyendo el marcador por el UUID confirmado:

```sql
insert into public.landing_admin_users (user_id, is_active)
values ('<uuid-confirmado>'::uuid, true)
on conflict (user_id) do update set is_active = excluded.is_active;
```

Para quitar el acceso, cambiar `is_active` a `false` para ese UUID. Una sesión existente pierde el permiso de administrador en su siguiente consulta. El borrado de la cuenta Auth también quita la membresía mediante la clave foránea, pero tiene efectos fuera de la landing.

En el proyecto existe `on_auth_user_created_profile`. Después de insertar una cuenta en `auth.users`, este trigger ejecuta `private.handle_new_user_profile()` y crea el perfil de Fidelización. Una cuenta administrativa nueva sigue ese flujo y aparece en Fidelización. Si se autoriza una cuenta existente, el alta en la lista administrativa no inserta de nuevo en Auth. El perfil y sus datos no otorgan permisos del administrador. Si falla el trigger, resolver el alta en el flujo existente de Fidelización antes de asignar el permiso.

## Validación aislada

En un Supabase **local descartable** (CLI inicializada fuera del checkout si hace falta), ejecutar la migración y luego `supabase/tests/landing_admin_security.sql` con `psql -v ON_ERROR_STOP=1` usando la URL del Postgres local. La suite revierte los datos de prueba. Para una prueba de convivencia con Fidelización, usar un entorno aislado que ya tenga instalado su esquema y su trigger. Si el trigger requiere datos adicionales de alta, crear los dos usuarios de prueba vía Auth y adaptar los UUID del fixture.

Además, probar mediante la API de Storage local con sesiones de administrador activo, usuario común y administrador dado de baja. Comprobar carga, actualización y borrado autorizados, descarga pública del objeto por URL, rechazo de SVG y archivos de más de 5.242.880 bytes, y que un traslado desde otro bucket no eluda el permiso. Verificar también que una cuenta invitada genere su perfil de Fidelización y que la invitación no conceda acceso administrativo por sí sola.

## Rollback

Antes de revertir, coordinar una ventana sin cargas y respaldar las cuatro tablas y las imágenes que deban conservarse. Vaciar y eliminar **sólo** `landing-images` con Dashboard o API de Storage para que se borren también los archivos. Si el bucket no se puede eliminar, detener el rollback e investigar. Luego versionar esta reversión como una migración compensatoria si la original ya figura en el historial:

```sql
begin;
drop policy if exists landing_images_admin_manage on storage.objects;
drop policy if exists landing_images_insert_guard on storage.objects;
drop policy if exists landing_images_update_guard on storage.objects;
drop policy if exists landing_images_delete_guard on storage.objects;
drop table public.landing_site_content;
drop table public.landing_featured_products;
drop table public.landing_promotions;
drop table public.landing_admin_users;
drop function landing_private.set_timestamps();
drop function landing_private.is_active_admin();
drop schema landing_private;
commit;
```

La reversión conserva las cuentas de Auth, los perfiles y los demás objetos de Fidelización. Evitar `CASCADE` en el rollback para detectar dependencias añadidas después de esta fase.

Documentación consultada de Supabase: [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Data API](https://supabase.com/docs/guides/api/securing-your-api), [creación y límites de buckets](https://supabase.com/docs/guides/storage/buckets/creating-buckets) y [control de acceso a Storage](https://supabase.com/docs/guides/storage/security/access-control).

## Fase 2 · acceso al administrador

Servir el repositorio por HTTP y abrir `/admin/` en local. En GitHub Pages,
funciona en `/inedita-landing/admin/` y en `/admin/` cuando se usa dominio propio.
Las secciones usan fragmentos, por ejemplo `admin/#promociones`. La configuración
del navegador está en `admin/config.js` y usa solamente la URL del proyecto y su
clave publicable. El SDK carga desde jsDelivr con versión fija e integridad SRI.

Para habilitar el panel en un entorno, aplicar allí primero la fase 1 y luego
la migración incremental `*_landing_admin_login.sql`. La RPC
`public.landing_admin_authorized()` devuelve sólo la autorización de la sesión
actual y se concede a `authenticated`. Reutiliza la comprobación privada de
RLS y no concede acceso a `landing_admin_users`. El resto del control de datos
sigue en RLS. Si la RPC falta o falla, el panel queda cerrado.

El SDK conserva la sesión en el navegador bajo una clave propia del administrador.
El panel consulta la RPC al restaurar la sesión, iniciar sesión, recibir un
cambio de Auth, volver a una pestaña visible o cambiar de sección. El cierre
de sesión tiene alcance local. No se cambia la configuración de Auth de
Fidelización. La etiqueta robots pide a los buscadores que no indexen el panel;
el HTML estático puede servirse públicamente y la autorización se verifica en
la base.

En Supabase local, ejecutar `supabase/tests/landing_admin_login_security.sql`
con `psql -v ON_ERROR_STOP=1` después de ambas migraciones. Para la prueba de
integración por navegador, dirigir `admin/config.js` a una instancia de prueba
en una copia local y comprobar el acceso con cuentas activa, común y
desactivada. Verificar restauración tras recargar, cierre de sesión local,
credenciales incorrectas y rechazo cuando no responde la RPC. Las pruebas
reales de Storage y del trigger de Fidelización siguen pendientes.

Para revertir sólo la fase 2, retirar el acceso estático y versionar una
migración compensatoria con
`drop function public.landing_admin_authorized();`. La fase 1 se conserva.

## Fase 3 · promociones e imágenes

En `/admin/#promociones`, el administrador puede crear, editar y eliminar
promociones. Las fechas opcionales se muestran y se ingresan con la hora de
San Juan (`America/Argentina/San_Juan`). La base conserva `timestamptz`. Los
registros publicados y activos se muestran como programados antes del inicio,
vigentes desde el inicio inclusive y vencidos desde el vencimiento inclusive.
Los borradores y las promociones pausadas conservan su estado fuera de ese
intervalo. Las promociones publicadas con `is_active = false` aparecen como
pausadas y se reactivan al volver a publicarlas.

La migración incremental `*_landing_promotion_images.sql` agrega
`image_path` e `image_alt` opcionales a `landing_promotions`. Cada ruta es
única y usa un UUID bajo `promotions/`. El texto alternativo es opcional y
requiere una imagen. El administrador reutiliza las políticas existentes y
el bucket público `landing-images`. Al guardar, el archivo se vuelve público
desde la carga, incluso si la promoción queda en borrador.

El panel sube la imagen nueva con una ruta única y guarda la fila antes de
retirar la anterior. Una edición o eliminación comprueba la revisión de la
fila para evitar sobrescribir cambios simultáneos. Antes de borrar un objeto,
el panel consulta referencias en promociones y productos. Storage y Postgres
se operan con solicitudes separadas. Si se pierde la confirmación, falla la
limpieza o se interrumpe la sesión, puede quedar un objeto público sin
referencias. Para limpiar esos objetos, comprobar primero sus referencias y
que no haya cargas en curso. Reservar las rutas de `promotions/` para este
flujo y evitar reasignar rutas de imágenes en paralelo desde otros clientes.

### Validación focalizada

- `node --test tests/promotion-data.test.mjs` verifica fechas, límites de
  vigencia, reglas del formulario y las firmas y el tamaño de los archivos.
- En PostgreSQL embebido (PGlite), se ejecutó `landing_promotion_images.sql`
  contra las tres migraciones con roles y tablas de infraestructura de prueba.
  Se verificaron el CRUD administrativo, la visibilidad anónima y el rechazo
  de escrituras para un usuario común, las restricciones de imagen y la
  compatibilidad con filas anteriores a la migración.
- En Chromium con el SDK real y respuestas de Supabase simuladas, se probaron
  el acceso denegado, los formularios a 1440 y 360 px, la hora de San Juan
  en un navegador con otra zona horaria, los cinco estados efectivos, las
  vistas previas y el flujo de carga, reemplazo y eliminación. Se cubrieron
  tipo y tamaño rechazados, cancelación, conflictos y fallos parciales.
- Queda pendiente repetir el flujo completo en una instancia descartable de
  Supabase con sesiones de prueba. En particular, verificar los permisos de
  Storage, la descarga pública desde la carga, los límites efectivos del
  bucket y las respuestas de PostgREST ante escrituras rechazadas o sin filas.
  Ejecutar allí la prueba SQL de esta fase con `psql -v ON_ERROR_STOP=1`
  tras aplicar las migraciones en esa instancia.

## Fase 4 · productos destacados y contenido editable

En /admin/#productos se gestionan los productos destacados. La lectura pública
por RLS requiere estado publicado y visibilidad habilitada. Los enlaces requieren
HTTPS, un subdominio de mitiendanube.com y una barra después del dominio.

Los productos reutilizan el bucket y las validaciones de imagen de promociones.
Cada carga usa un UUID nuevo bajo products/. El esquema de productos sólo limita
la longitud de image_path. La aplicación genera las rutas únicas y reserva la
limpieza automática para las rutas de productos que siguen ese formato. Conserva
las imágenes con referencias en cualquiera de las dos tablas. La imagen es
pública desde la carga, incluso para un producto en borrador.

En /admin/#contenido se editan los cinco campos permitidos. Las migraciones
crean la tabla vacía. El primer guardado inicializa la fila de esa clave fija.
El esquema guarda una sola versión por clave. Guardar un borrador reemplaza el
valor anterior y lo retira de la lectura pública, al igual que desactivar.
Publicar hace que el texto guardado quede disponible por RLS. La fase 5
usa estos valores en la landing y conserva un texto de respaldo por clave.

Ejecutar node --test tests/featured-content.test.mjs para validar los datos
del formulario y node --test tests/promotion-data.test.mjs para comprobar la
lógica compartida con promociones.

## Fase 5 · lectura pública en la landing

La página carga el HTML original primero. Consulta las tres tablas en paralelo
con el SDK fijado en el administrador, la clave publicable y un cliente sin
sesión persistente. RLS controla qué filas puede leer. La carga de datos tiene
un presupuesto de cinco segundos, incluida la carga del SDK. Cada lectura
puede completar independientemente. La landing consulta los datos al abrirse.

- Portada: `hero_title` y `hero_description`.
- Local: `location_address`, `location_note` y `shipping_note`.
- Promociones y productos: orden ascendente por `sort_order` e `id`.
  La sección de promociones aparece si la lectura devuelve alguna vigente.
  Los productos con un enlace válido se agregan a la colección bajo
  «Productos en Tiendanube». La selección fotográfica original conserva sus
  enlaces internos.
- Las imágenes usan rutas relativas al bucket público `landing-images`.
  Si falla una imagen, se conserva la información de la publicación y el
  enlace del producto. Los objetos del bucket son públicos desde la carga,
  como se documenta en las fases 3 y 4.

### Validación ejecutada

- **Código y base local.** `node --test tests/*.test.mjs` y
  `git diff --check`. Las tres migraciones y las tres pruebas SQL existentes
  pasaron en PostgreSQL embebido (PGlite) con tablas y roles de infraestructura
  de prueba. Se comprobó la visibilidad por RLS y el acceso administrativo
  en la base local.
- **Navegador con respuestas simuladas.** Chromium ejecutó el SDK real
  2.121.0 y la landing bajo `/` y `/inedita-landing/`, a 320, 390, 768 y
  1440 px. Se probaron los cinco textos, borradores, promociones programadas,
  pausadas y vencidas, productos inactivos, orden y paginación, URLs seguras
  de Tiendanube, rutas inválidas y fallos de imagen. También se simularon
  lecturas vacías, respuestas inválidas, fallos de red y solicitudes
  pendientes, además del inicio y cierre de sesión y la navegación del
  administrador. La consulta pública conservó el rol anónimo aun con sesión
  administrativa en el mismo navegador.

### Pendientes para la validación final

- Repetir las lecturas anónimas de PostgREST y la descarga de imágenes con datos
  de prueba en una instancia autorizada. El proxy de este entorno rechazó las
  solicitudes al proyecto real. Confirmar la visibilidad de cada estado y
  verificar el inicio de sesión y los flujos del administrador contra esa
  instancia.
- Verificar el despliegue en GitHub Pages bajo `/inedita-landing/` y en el
  dominio propio, y abrir los enlaces de los productos publicados para
  comprobar su destino y disponibilidad en Tiendanube. Las pruebas locales
  reprodujeron ambas rutas y usaron enlaces de ejemplo.
- Mantener `noindex,nofollow` hasta contar con autorización comercial.
