# Gestión de clientas

En `/admin/#clientas`, una cuenta con membresía administrativa activa puede
registrar, editar, buscar y eliminar fichas, dar de baja de novedades y
exportar los resultados a CSV. El archivo contiene datos personales. Guardalo
con acceso restringido y eliminalo cuando deje de ser necesario.

En `/#registro`, el alta voluntaria pide nombre, apellido y correo; el teléfono
es opcional en ambos formularios. La casilla de comunicaciones es independiente
y aparece desmarcada. Las altas manuales empiezan sin suscripción. Cuando una
clienta marca la casilla en la landing, la base asigna la fecha, el origen y la
versión del consentimiento. Una baja conserva la evidencia. Cambiar el correo
da de baja la suscripción y quita la evidencia vinculada a la dirección
anterior. Eliminar la ficha borra también su evidencia.

## Acceso a los datos

La landing usa la clave pública del proyecto Supabase de INÉDITA
(`xvjkwhrzkgxpqxrklpju`) y hace un POST a `/rest/v1/rpc/landing_register_customer`.
La función acepta únicamente los datos de contacto y la elección de la casilla.
Normaliza los campos antes de insertar, y las restricciones de PostgreSQL
validan los datos y aseguran un correo único. Un alta y un duplicado válido
devuelven la misma respuesta vacía. El duplicado conserva la ficha y el
consentimiento registrados.

La función tiene permisos de escritura acotados por su implementación y se
concede únicamente a `anon`. Ese rol carece de permisos directos sobre la tabla.
El panel consulta la tabla por la Data API bajo RLS y los permisos de escritura
por columna reservan la evidencia de consentimiento a la base. La autorización
usa la membresía administrativa activa del proyecto.

El alta es pública y puede recibir registros automatizados con datos de
contacto válidos. Tampoco verifica la titularidad del correo. No se deben usar
estos registros para campañas hasta definir un mecanismo de confirmación en
la fase de comunicaciones.

## Validación previa a publicar

Probar [la migración](../supabase/migrations/20261227165427_landing_clientas.sql)
y [la suite SQL](../supabase/tests/landing_clientas.sql) con una base descartable
que incluya las migraciones anteriores. Verificar además los dos formularios
contra la Data API de prueba y revisar el aviso de privacidad y la retención.

El historial de Instagram figura como `20261225132232` en el proyecto y
`20261225131440` en Git. Comparar el SQL aplicado y reconciliar ese historial
antes de ejecutar migraciones en el proyecto.
