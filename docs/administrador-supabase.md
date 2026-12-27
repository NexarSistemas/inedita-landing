# Administrador de INÉDITA

El proyecto exclusivo de la landing y del administrador es `inedita-landing` (`xvjkwhrzkgxpqxrklpju`, región `sa-east-1`, plan Free). Fidelización opera en su propio proyecto y mantiene sus cuentas, datos y migraciones.

## Orden de migraciones

Confirmar el ID de destino y revisar el historial y el catálogo antes de aplicar cambios. Las migraciones requieren la infraestructura de un proyecto Supabase, en particular `auth.users`, `auth.uid()`, `storage.buckets`, `storage.objects` y sus roles de API. Sobre un proyecto independiente vacío, aplicar estos archivos en orden:

1. `20261224015802_landing_admin_schema.sql` crea las cuatro tablas, las funciones privadas, RLS y el bucket `landing-images`.
2. `20261224021506_landing_admin_login.sql` agrega la RPC, que depende de la función privada de la primera migración.
3. `20261224023000_landing_promotion_images.sql` agrega las columnas anulables y las restricciones de imágenes en promociones.
4. `20261224034141_landing_admin_integridad_funcional.sql` valida rutas de imágenes, incorpora la consulta de promociones con hora de la base y separa los borradores de contenido.

Cada archivo se aplica en su propia transacción. Ante una colisión o un fallo, revisar el historial y los objetos existentes antes de reanudar. Coordinar el frontend y la migración de la fase 6A.2 con el panel cerrado a ediciones. La versión nueva usa las RPC de la migración y las versiones anteriores del panel pierden el permiso de escritura directa de contenido.

## Acceso y configuración

- `anon` y usuarios autenticados sin acceso administrativo leen sólo registros publicados y activos. En promociones se exige además `starts_at <= ahora < ends_at` para los límites informados. Las fechas son `timestamptz`. Usar `sort_order, id` para ordenar promociones y productos.
- Administradores activos pueden leer y editar los tres recursos, incluidos borradores y pausados. La condición se consulta en la base en cada nueva sentencia. Los roles de la API carecen de permisos sobre `landing_admin_users`. El rol propietario de base es la vía operativa para gestionar la lista.
- Las claves iniciales son `hero_title`, `hero_description`, `location_address`, `location_note` y `shipping_note`. Guardar texto plano y renderizarlo como texto en el futuro panel. Para sumar claves, versionar la restricción.
- Los productos aceptan HTTPS bajo un subdominio de `mitiendanube.com`. Antes de admitir un dominio personalizado, verificar que sea de la tienda y ampliar la lista mediante otra migración. `image_path` es la ruta relativa dentro del bucket y no establece una relación con Storage.
- Comprobar que `public` esté expuesto en Data API y mantener `landing_private` fuera de los esquemas expuestos. La landing usa la clave publicable sin sesión. El administrador usa la misma clave con la sesión del usuario. La migración define grants por tabla y usa los grants de Storage que Supabase ya administra.
- Storage admite `image/jpeg`, `image/png` y `image/webp` según el tipo MIME y limita cada archivo a 5 MiB (5.242.880 bytes). La descarga por URL pública está disponible desde la carga, aunque la fila que referencia la imagen sea un borrador. Subir únicamente imágenes aptas para difusión pública. El límite MIME no sustituye una inspección del contenido. La política de este bucket permite listar y editar objetos a administradores activos. Las guardas de escritura se limitan al bucket de esta fase.

## Alta y baja administrativas

Antes de habilitar el panel, el responsable técnico debe confirmar en Authentication que el registro público esté deshabilitado en `inedita-landing` (opción **Allow new users to sign up** desactivada). Cada administrador usa una cuenta individual bajo su control.

Para el alta, el responsable técnico verifica la identidad, crea o invita la cuenta desde el Dashboard de Auth del proyecto exclusivo y confirma el UUID. La cuenta por sí sola tiene permisos de usuario común. El responsable activa la membresía con el rol propietario de la base, sustituyendo el marcador por el UUID confirmado:

```sql
insert into public.landing_admin_users (user_id, is_active)
values ('<uuid-confirmado>'::uuid, true)
on conflict (user_id) do update set is_active = excluded.is_active;
```

Para la baja, el responsable desactiva la membresía y comprueba que la operación devuelve el UUID esperado:

```sql
update public.landing_admin_users
set is_active = false
where user_id = '<uuid-confirmado>'::uuid
returning user_id, is_active;
```

Una sesión existente pierde el permiso de administrador en la siguiente consulta sujeta a RLS o a la RPC. Si la cuenta termina su relación con INÉDITA, se pierden credenciales o hay indicios de compromiso, revocar también todas sus sesiones en Supabase Auth mediante el procedimiento privilegiado del responsable técnico. La revocación impide renovar sesiones, pero un JWT ya emitido puede seguir válido hasta expirar. La baja de la membresía es el paso inmediato para cortar el acceso administrativo. El cierre de sesión del panel tiene alcance local. [Sesiones de Supabase](https://supabase.com/docs/guides/auth/sessions)

## Validación aislada

En un Supabase **local descartable** (CLI inicializada fuera del checkout si hace falta), aplicar las tres migraciones y ejecutar los tres SQL de `supabase/tests/` con `psql -v ON_ERROR_STOP=1` usando la URL del Postgres local. Las pruebas revierten los datos de prueba. El bucket secundario y la política permisiva del fixture comprueban el alcance de las guardas de Storage.

Mediante Auth local, comprobar que el registro público se rechaza, que la invitación por sí sola concede acceso común y que activar o desactivar la membresía produce el resultado esperado con una sesión existente. Probar también la revocación de sesiones. Mediante la API de Storage local, comprobar los permisos de administrador activo, usuario común y administrador dado de baja, la descarga pública, el rechazo de SVG y del exceso de 5.242.880 bytes y los traslados entre buckets.

## Rollback

1. Confirmar el ID del entorno y las migraciones aplicadas. Congelar escrituras y cargas, revocar temporalmente el acceso de operación según corresponda y desplegar el respaldo estático con `noindex,nofollow`.
2. Respaldar las cuatro tablas, incluida la membresía, y descargar todos los objetos de `landing-images`. Guardar un inventario con rutas, tamaños, tipos MIME y sumas de verificación. Comparar el inventario con el bucket y las referencias de la base. Verificar las sumas de las copias y ensayar la restauración en un entorno descartable. Si el respaldo está incompleto o la restauración falla, detenerse antes de borrar datos.
3. Revisar dependencias y ensayar el SQL contra una copia del esquema que se va a revertir. Si se aplicaron las tres migraciones, usar [`supabase/rollback/landing_admin.sql`](../supabase/rollback/landing_admin.sql). Retira primero las restricciones y columnas de imágenes, luego la RPC y por último las políticas, tablas, funciones privadas y esquema. Ante un estado parcial, revertir sólo las etapas aplicadas, en orden inverso. Mantener las eliminaciones explícitas y sin `CASCADE` para que una dependencia inesperada aborte la transacción. Registrar la reversión como migración compensatoria cuando las originales figuren en el historial.
4. Confirmar que se completó la transacción SQL antes de vaciar y eliminar únicamente `landing-images` mediante la API o el Dashboard de Storage. Si falla la transacción, investigar con los archivos intactos. Si falla Storage después del SQL, conservar las copias y el inventario, registrar el estado parcial y reanudar únicamente la limpieza de ese bucket. No borrar las filas de Storage mediante SQL.
5. Verificar la ausencia de los objetos retirados y del bucket, la conservación de las cuentas de Auth y el funcionamiento de la landing estática.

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

El SDK conserva la sesión en el navegador bajo una clave propia del administrador
que incluye la referencia del proyecto.
El panel consulta la RPC al restaurar la sesión, iniciar sesión, recibir un
cambio de Auth, volver a una pestaña visible o cambiar de sección. El cierre
de sesión tiene alcance local. La etiqueta robots pide a los buscadores que no indexen el panel;
el HTML estático puede servirse públicamente y la autorización se verifica en
la base.

En Supabase local, ejecutar `supabase/tests/landing_admin_login_security.sql`
con `psql -v ON_ERROR_STOP=1` después de ambas migraciones. Para la prueba de
integración por navegador, dirigir `admin/config.js` a una instancia de prueba
en una copia local y comprobar el acceso con cuentas activa, común y
desactivada. Verificar restauración tras recargar, cierre de sesión local,
credenciales incorrectas y rechazo cuando no responde la RPC. Las pruebas
reales de Auth, PostgREST y Storage quedan para la fase 6B.

Para revertir sólo la fase 2, retirar el acceso estático y versionar una
migración compensatoria con
`drop function public.landing_admin_authorized();`. La fase 1 se conserva.

## Fase 3 · promociones e imágenes

El flujo de imágenes vigente se describe en la fase 6A.2.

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

El flujo vigente de imágenes y borradores se describe en la fase 6A.2.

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

La fase 6A.2 actualiza la lectura de promociones durante la sesión.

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

- En la fase 6B, comprobar las lecturas anónimas de PostgREST, la descarga de
  imágenes, la visibilidad de cada estado y los flujos de Auth y del
  administrador en la instancia autorizada para INÉDITA.
- Verificar el despliegue en GitHub Pages bajo `/inedita-landing/` y en el
  dominio propio, y abrir los enlaces de los productos publicados para
  comprobar su destino y disponibilidad en Tiendanube. Las pruebas locales
  reprodujeron ambas rutas y usaron enlaces de ejemplo.
- Mantener `noindex,nofollow` hasta contar con autorización comercial.


## Fase 6A.2 · integridad funcional

### Imágenes y reintentos

- PostgreSQL, el panel y la landing aplican el mismo contrato de rutas para cada
  recurso. Las promociones aceptan UUID v4 bajo `promotions/`. Los productos
  admiten rutas relativas seguras anteriores, incluso compartidas. Una ruta
  antigua inválida de producto se puede quitar o reemplazar y las ediciones
  ajenas a la imagen siguen disponibles.
- El panel genera rutas por archivo bajo `promotions/` o `products/` y carga con
  `upsert: false`. Si la confirmación es ambigua, vuelve a leer el objeto por
  la misma ruta y compara sus bytes antes de referenciarlo. Cada alta conserva
  el mismo UUID de fila mientras se reintenta en el formulario. La inserción
  puede crear la fila una sola vez. Una lectura por UUID permite distinguir la
  fila ya guardada de una discrepancia. Las ediciones y las bajas usan
  `updated_at` como precondición.
- Si se pierde la respuesta del guardado, el panel conserva los datos del
  intento pendiente. Si se abandona el formulario o se recarga el navegador,
  revisar el listado antes de recrear el registro. Un objeto puede quedar
  público aunque el guardado se cancele, falle o nunca se confirme.
- El panel conserva los archivos al quitar, reemplazar o eliminar una
  referencia. La limpieza posterior corresponde a una ventana técnica
  autorizada en `xvjkwhrzkgxpqxrklpju`. Retirar clientes anteriores y pausar
  cargas y escrituras desde todos los clientes antes de inventariar.
  Respaldar el bucket y cruzar el inventario exacto de rutas con
  `landing_promotions.image_path` y `landing_featured_products.image_path`,
  incluidos todos los estados. Revisar también enlaces públicos usados fuera
  de la aplicación. Mantener los escritores en pausa hasta terminar cualquier
  borrado manual por la API de Storage, y conservar todo candidato dudoso.
  Las políticas del bucket siguen vigentes, así que un cliente privilegiado
  que borre archivos por su cuenta puede romper referencias.

### Vigencia de promociones

`landing_public_promotions()` devuelve en una sola respuesta la hora de la
sentencia, las filas permitidas por RLS y la fecha del próximo inicio de una
promoción publicada y activa. Esa fecha es el único dato que se revela de
promociones futuras. La landing vuelve a consultar al recuperar visibilidad y
al alcanzar un límite de inicio o vencimiento. También revalida cada cinco
minutos mientras está visible para descubrir cambios de programación durante
la sesión. Un reloj monotónico estima el tiempo transcurrido desde la muestra
del servidor. La landing retira las promociones al alcanzar su límite de
vigencia o si la actualización falla, y conserva el respaldo HTML existente.
El panel sincroniza sus etiquetas de vigencia con la hora de la base.

### Borradores y publicación

Las cinco claves existentes se editan en el mismo panel. Guardar borrador
actualiza sólo `landing_site_content_drafts`. Publicar escribe el texto en
`landing_site_content` y consume el borrador en la misma transacción.
Desactivar retira la publicación y conserva el borrador independiente. La
RPC compara ambas versiones y serializa las operaciones por clave. Sus
permisos y RLS limitan los borradores a administradores activos. Las publicaciones
y los textos pausados anteriores se conservan. La migración copia las filas
previas en estado `draft` a la tabla de borradores.

### Reversión de esta fase

Coordinar la reversión del frontend y del SQL con el panel cerrado a ediciones.
Respaldar las dos tablas de contenido antes de ejecutar
[`landing_admin_integridad_funcional.sql`](../supabase/rollback/landing_admin_integridad_funcional.sql).
El esquema anterior tiene espacio para un texto por clave. La reversión
rescata los borradores sin publicación y, si existen dos versiones, preserva
la publicación y deja el borrador en el respaldo. Para revertir las fases
anteriores, ejecutar primero esta reversión incremental. Las imágenes siguen
el procedimiento técnico descrito arriba.

### Validación de la fase

- JavaScript con `node --test tests/*.test.mjs`, con simulaciones de respuestas
  perdidas, reintentos, diferencias de versión y referencias de imágenes.
- PostgreSQL aislado con infraestructura de prueba para Auth y Storage. Se
  reutilizaron las tres suites SQL acreditadas en el esquema anterior y tras
  revertir. Las suites de autorización y de promociones también se ejecutaron
  con el esquema nuevo, junto con
  [la suite de integridad](../supabase/tests/landing_admin_integridad_funcional.sql).
  Se verificó la aplicación, la conservación de registros anteriores, la
  reversión y la reaplicación. La suite original de seguridad de fase 1
  comprueba permisos de escritura directa que esta fase sustituye por la RPC.
  En PostgreSQL 17.12 con dos conexiones reales se verificaron el conflicto
  de publicación ante un borrador concurrente, la unicidad de un alta en
  paralelo, el rechazo de una edición con `updated_at` anterior y una
  referencia de imagen creada mientras otra se eliminaba.
- Chromium con SDK 2.121.0 y API simulada, en `/` y `/inedita-landing/`.
  Se probó desfase de reloj, inicio, vencimiento, visibilidad, errores de API,
  productos, contenido, borrador y publicación, y reintento de alta desde
  el panel. Queda pendiente repetir la integración con Auth, PostgREST y
  Storage reales en un Supabase descartable. El registro de imágenes de
  contenedor de la CLI devolvió HTTP 403 en el entorno de prueba.

Documentación de Supabase consultada para esta fase.
[Funciones y permisos](https://supabase.com/docs/guides/database/functions) ·
[RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) ·
[Cargas y concurrencia en Storage](https://supabase.com/docs/guides/storage/uploads/standard-uploads) ·
[Reintentos del SDK](https://supabase.com/docs/guides/api/automatic-retries-in-supabase-js).

## Productos, ubicación y acciones rápidas

La sección **Productos destacados** se administra desde Productos y conserva
las anclas de Colección. La imagen, el título, la categoría, el orden y la
visibilidad se gestionan desde el panel. El enlace de compra es opcional.
Las imágenes de las tarjetas originales se sirven desde `assets/img/` hasta
que se quitan o reemplazan en el panel. Las otras imágenes usan el bucket
existente.

En Promociones y Productos, **Publicar** y **Despublicar** cambian
solamente `status` y usan `updated_at` para detectar cambios concurrentes.
En Promociones, la vigencia se calcula con la hora de la base y las fechas
se editan en hora de San Juan. La visibilidad se controla por separado.

Para editar **Cómo llegar**, usá el campo **Enlace de Google Maps** en
Contenido. Guardar un borrador conserva la publicación activa. Desactivar
retira el botón de la landing.

### Orden de aplicación

1. Confirmar que el esquema de las cinco migraciones originales esté presente.
   En producción se ejecutaron manualmente y falta conciliar su historial.
2. Tras la autorización correspondiente, ejecutar únicamente
   [la migración incremental](../supabase/migrations/20261224140000_landing_productos_y_ubicacion.sql).
   Agrega la categoría, registra una sola vez las tres tarjetas originales y
   publica el enlace provisto. Si existe un producto con el mismo título
   ignorando mayúsculas y espacios exteriores, conserva esa fila tal como
   está. El alta inicial y el cambio de esquema se ejecutan en la misma
   transacción.
3. Tras confirmar la migración, publicar el frontend. La colección usa las
   filas publicadas de la base. Si la lectura falla, las anclas siguen
   disponibles y la colección queda sin tarjetas hasta la próxima carga.

Pruebas focalizadas con `node --test tests/*.test.mjs` y
[`landing_mejoras_panel.sql`](../supabase/tests/landing_mejoras_panel.sql)
en una base descartable después de las migraciones.

## Carrusel de portada

En **Portada**, cargá hasta tres imágenes JPG, PNG o WebP de hasta 5 MiB.
Podés reemplazarlas, editar el texto alternativo, ajustar el orden y elegir
entre 5 y 10 segundos. **Guardar borrador** conserva la versión publicada.
**Publicar** aplica el conjunto completo. Al publicar una lista vacía o
desactivar el carrusel, la landing muestra la foto original.

La clave `hero_carousel` guarda las rutas, el orden, los textos alternativos
y el intervalo en una sola revisión. Usa la RPC y las tablas de Contenido.
Las cargas usan rutas únicas bajo `hero/` en `landing-images`. El bucket
es público y los archivos cargados quedan accesibles por URL, incluidos los
borradores y los archivos que se quitan o reemplazan. Esto permite conservar
las referencias de cualquier revisión publicada. Si una imagen no se puede
cargar en la landing, se omite. Si ninguna carga, se mantiene la foto original.

### Aplicación

1. Confirmar que esté presente el esquema resultante de las seis
   migraciones anteriores, que ya fueron ejecutadas en producción. La
   conciliación de su historial sigue pendiente.
2. Con autorización, ejecutar únicamente
   [la migración del carrusel](../supabase/migrations/20261224150000_landing_carrusel_portada.sql)
   antes de publicar el frontend. La migración extiende la validación, habilita la clave en la RPC existente
   y deja la portada sin configurar.
3. Publicar el frontend y verificar el respaldo original. La primera
   configuración se publica desde **Portada**.

Pruebas focalizadas con `node --test tests/*.test.mjs` y
[`landing_carrusel_portada.sql`](../supabase/tests/landing_carrusel_portada.sql)
sobre una base descartable.


### Galería de Instagram

La pestaña Instagram administra imágenes, descripciones accesibles, enlaces directos a
publicaciones o reels propios, orden y estado. Las URL se normalizan a enlaces HTTPS
de Instagram sin parámetros de seguimiento. No se consulta la API de Instagram ni se
verifica la existencia o titularidad de la publicación: el administrador debe copiar
el enlace original correspondiente a la foto.

La migración incremental `20261225131440_landing_instagram.sql` agrega la tabla y
las políticas, sin cambiar el bucket `landing-images`. Las imágenes se guardan bajo
`instagram/`, con nombres únicos y sin sobrescritura. Como el bucket es público,
una imagen cargada puede consultarse por su URL incluso en borrador o después de
despublicar o eliminar la ficha. Los archivos anteriores se conservan por seguridad
ante escrituras concurrentes; la limpieza es técnica y manual.

La galería se oculta si no hay publicaciones válidas o si falla la consulta. Validar
la migración y la exposición de la tabla en un entorno aislado antes de aplicarla y
publicar el frontend, únicamente con autorización.

## Clientas

[Gestión de clientas, registro público y preparación de Resend](clientas-supabase.md).
