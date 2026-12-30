# INÉDITA San Juan

Landing de indumentaria basada en la demo original de INÉDITA. Las fotografías y el logo se extrajeron del HTML de referencia en sus formatos originales.

El sitemap incluye únicamente la portada pública. Las páginas de administración, desuscripción y error conservan su directiva `noindex` en HTML. `robots.txt` permite rastrearlas para que los buscadores puedan leer esa directiva.

## Vista local

Desde la raíz del repositorio, ejecutá `python -m http.server 8000 --bind 127.0.0.1` y abrí [la vista local](http://127.0.0.1:8000/). El sitio usa HTML, CSS y JavaScript nativo.

## Contenido y canales

- `index.html` organiza las secciones, los enlaces de Instagram y los datos de ubicación y envíos marcados como demostrativos.
- `assets/` contiene los estilos y las imágenes originales.
- `src/channels.js` configura el WhatsApp oficial y permite cargar la URL HTTPS de Tiendanube cuando esté confirmada. Con un valor `null`, la página muestra el estado pendiente del canal.
- `src/landing-content.js` consulta las publicaciones de Supabase con la clave pública y muestra los productos destacados con enlace de compra cuando está configurado. Ver [productos, ubicación y acciones rápidas](docs/administrador-supabase.md#productos-ubicación-y-acciones-rápidas).
- La landing y el administrador comparten la configuración del proyecto Supabase exclusivo `inedita-landing` en `admin/config.js`. El [procedimiento de operación](docs/administrador-supabase.md) cubre migraciones, altas, bajas y rollback.
