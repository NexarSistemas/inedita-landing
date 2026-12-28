# Gestión de clientas

En `/admin/#clientas`, una cuenta con membresía administrativa activa puede
registrar, editar, buscar y eliminar fichas. Los filtros por correo electrónico
y WhatsApp se pueden combinar con la búsqueda. El CSV usa los filtros aplicados
y distingue el permiso activo y la última autorización de cada canal. Contiene
datos personales. Guardalo con acceso restringido y eliminalo cuando deje de
ser necesario.

En `/#registro` y en las altas del panel, las dos casillas empiezan desmarcadas.
Se puede elegir un canal, ambos o ninguno. El teléfono es obligatorio para
autorizar WhatsApp. En el panel, al editar una ficha se muestran los permisos
vigentes. Para activar un canal o mantenerlo activo al cambiar su destino,
la administradora debe confirmar que la clienta autorizó expresamente ese
contacto. Si la clienta retira un permiso, desmarcá la casilla del canal.

La base asigna fecha, origen, versión y, cuando corresponde, el UUID de la
administradora para cada autorización. La ficha conserva el último
otorgamiento de cada canal incluso después de una baja. El historial privado
guarda los otorgamientos y retiros, incluido el contacto al que corresponden.
Si cambia un destino con permiso vigente, el historial registra una baja del
anterior y un alta del nuevo cuando ese canal queda autorizado. Cambiar solo
el formato de un número conserva el permiso. Eliminar definitivamente la ficha
borra también su historial, de acuerdo con el comportamiento de eliminación
existente.

## Acceso a los datos

La landing usa la clave pública del proyecto Supabase de INÉDITA
(`xvjkwhrzkgxpqxrklpju`) y hace un POST a `/rest/v1/rpc/landing_register_customer`.
La función normaliza y valida los datos de contacto y las dos elecciones.
Un alta y un duplicado válido devuelven la misma respuesta vacía. El duplicado
conserva la ficha y los permisos registrados. La firma anterior sigue
disponible para formularios ya abiertos y solo registra permiso de correo.

La función pública se concede únicamente a `anon`. El panel lee y elimina
fichas bajo la RLS existente. La RPC `landing_save_customer` comprueba la
membresía activa, la revisión de la ficha y la confirmación expresa al otorgar
permisos. Guarda los cambios y su evidencia en una transacción. El historial
queda en un esquema privado sin acceso directo por la Data API.

El alta pública puede recibir registros automatizados con datos de contacto
válidos. La validación de formato del correo y del teléfono no verifica su
titularidad.

## Migración incremental

Sobre una base descartable con la
[migración de clientas](../supabase/migrations/20261228005114_landing_clientas.sql)
ya aplicada, validar la
[migración de consentimiento por canal](../supabase/migrations/20261228020000_landing_consentimiento_por_canal.sql)
con fichas anteriores de ejemplo. La migración conserva el estado y la
evidencia de correo, incluso para permisos retirados, y deja WhatsApp sin
autorizar. La versión anterior no registraba la fecha de retiro. Ejecutar
[la suite SQL](../supabase/tests/landing_clientas.sql) y
`node --test tests/customer-data.test.mjs`. Verificar ambos formularios contra
la Data API de prueba. Coordinar la migración con el despliegue del panel,
ya que la versión anterior del panel requiere permisos de escritura directa
que la migración reemplaza por la RPC.
