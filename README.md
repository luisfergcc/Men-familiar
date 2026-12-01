# Menú Casa

App web instalable (PWA): menú rotativo, recetas con pasos de chef, lista de la compra y botón «Ir a Mercadona a comprar». Son archivos sueltos (sin carpetas) para subirlos a GitHub Pages arrastrándolos. Tus datos (compras, ajustes, fotos propias) se guardan solo en tu dispositivo.

## Archivos que se suben a GitHub (todos sueltos)
`index.html`, `app.js`, `app.css`, `menu.json`, `sw.js`, `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, `apple-touch-icon.png`
(`README.md` y `PROMPTS_FOTOS_GEMINI.md` son opcionales.)

## Publicar desde la web de GitHub
1. github.com → **New repository** → nombre `menu-casa` → **Public** → *Create repository*.
2. **uploading an existing file** → selecciona todos los archivos de la lista (Cmd+A dentro de la carpeta) y arrástralos → *Commit changes*.
3. **Settings → Pages** → *Deploy from a branch* → `main` / `/ (root)` → *Save*.
4. En 1-2 min aparece la dirección `https://TU_USUARIO.github.io/menu-casa/`.

## Instalar en el iPhone
Safari → abre la dirección → Compartir → **Añadir a pantalla de inicio**. Después: Más → **Conectar con Mercadona** para crear el marcador que rellena el carrito (nunca paga por ti).

## Fotos de las recetas
Genera con Gemini usando `PROMPTS_FOTOS_GEMINI.md`. Nombre exacto: `foto-<id>.jpg` (por ejemplo `foto-l_lentejas.jpg`). Súbelas al repositorio con *Add file → Upload files*, o desde la app (Más → Fotos) si solo las quieres en tu móvil.

## Actualizar
Sube el archivo cambiado (mismo nombre, sustituye) y recarga la app dos veces. Si cambias archivos de la app, sube el número de `VERSION` en `sw.js`.
