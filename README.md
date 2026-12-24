# INÉDITA San Juan

Landing de indumentaria basada en la demo original de INÉDITA. Las fotografías y el logo se extrajeron del HTML de referencia en sus formatos originales.

La demo mantiene `noindex,nofollow`. Retirar esta directiva antes del lanzamiento comercial.

## Vista local

Desde la raíz del repositorio, ejecutá `python -m http.server 8000 --bind 127.0.0.1` y abrí [la vista local](http://127.0.0.1:8000/). El sitio usa HTML, CSS y JavaScript nativo.

## Contenido y canales

- `index.html` organiza las secciones, los enlaces de Instagram y los datos de ubicación y envíos marcados como demostrativos.
- `assets/` contiene los estilos y las imágenes originales.
- `src/channels.js` configura el WhatsApp oficial y permite cargar la URL HTTPS de Tiendanube cuando esté confirmada. Con un valor `null`, la página muestra el estado pendiente del canal.
- `src/promotions.js` devuelve la promoción de muestra a través de `listPromotions()`. Una futura fuente de Supabase puede implementar esa función asincrónica y devolver los campos `title`, `description` e `isDemo` para que `src/main.js` renderice el contenido.
