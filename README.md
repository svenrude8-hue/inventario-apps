# Sistema de Inventario + Escáner POS (Google Sheets)

Este proyecto contiene **dos aplicaciones web conectadas entre sí** que usan una sola hoja de **Google Sheets** en tu cuenta de Google como base de datos (sin servidores pagos ni bases de datos externas):

1. **App 1 — Gestión de Inventario (`inventario.html`)**:
   - Interfaz gráfica para agregar, editar, buscar y eliminar productos.
   - Control de stock con botones `+` / `−`, alertas de stock bajo/agotado, costos y márgenes.
   - **Precios de venta estimados** (referenciales, editables en cualquier momento).
   - Pestaña **Ventas y rebajas** para ver cuánto se cobró realmente frente al precio estimado y anular ventas (restaurando stock).
   - Exportación e importación en CSV compatible con Google Sheets / Excel.

2. **App 2 — Escáner POS y Etiquetas (`ventas.html`)**:
   - **Escáner con cámara del teléfono** (QR, Code 128, Code 39, EAN-13, UPC).
   - **Entrada manual / lector USB** por SKU.
   - **Precios flexibles y rebajas**: al agregar un producto al carrito, el precio estimado aparece como referencia y puedes escribir un precio final distinto o usar chips rápidos (`-5%`, `-10%`, `-15%`, `-20%`).
   - Al confirmar la venta se **descuenta el stock automáticamente** en `Productos` y se guarda el detalle (precio estimado, precio final, rebaja, método de pago y nota) en `Ventas`.
   - **Generador de etiquetas**: crea **códigos QR** o **códigos de barras Code 128** por producto, elige cuántas copias imprimir, decide si mostrar el precio estimado o no, descarga en PNG o imprime la hoja de etiquetas.

3. **Backend en Google Sheets (`backend/Codigo.gs`)**:
   - Crea y mantiene automáticamente las pestañas:
     - `Productos`
     - `Ventas`
     - `Resumen` (con fórmulas automáticas de valor del inventario, ingresos reales y total de rebajas otorgadas).

---

## Paso 1: Conectar tu hoja de Google Sheets

1. Entra a [sheets.new](https://sheets.new) con tu cuenta de Google y nombra la hoja (por ejemplo: `Mi Inventario`).
2. En el menú superior selecciona **Extensiones → Apps Script**.
3. Borra el código que aparece por defecto y pega todo el contenido de [`backend/Codigo.gs`](backend/Codigo.gs).
4. Guarda el proyecto (`Ctrl + S` / `Cmd + S`).
5. *(Opcional)* Selecciona la función `inicializarHojas` y pulsa **Ejecutar** (te pedirá autorizar el script con tu propia cuenta de Google).
6. Pulsa **Implementar → Nueva implementación**:
   - **Tipo**: `Aplicación web`
   - **Ejecutar como**: `Yo` (tu correo)
   - **Quién tiene acceso**: `Cualquier persona`
7. Copia la **URL de la aplicación web** (termina en `/exec`).
   - *Nota:* **No necesitas abrir esa URL en el navegador.** Si la abres y ves algo como `{"ok":true,"products":[],"sales":[],...}`, significa que tu backend quedó **instalado y funcionando correctamente**.
8. Abre **`inventario.html`** (doble clic en el archivo desde tu carpeta `inventario-apps`, o desde la URL publicada en Netlify/GitHub Pages).
   - Haz clic en el botón **Modo local** (arriba a la derecha).
   - Pega la URL `/exec` que copiaste en el campo **URL de la aplicación web**.
   - Pulsa **Probar y guardar**.
   - Repite el mismo paso en **`ventas.html`** (o guarda la configuración en el mismo navegador / teléfono).

> **Seguridad opcional**: Si quieres evitar que alguien con tu URL pueda consultar o modificar datos, escribe una contraseña en la línea `const CLAVE_API = '...';` dentro de `Codigo.gs`, vuelve a implementar una nueva versión y coloca esa misma clave en la configuración de ambas apps.

---

## Paso 2: Usarla en tu teléfono (HTTPS para la cámara)

Los navegadores móviles (Chrome en Android / Safari en iOS) exigen **HTTPS** para permitir el acceso a la cámara. Puedes publicar esta carpeta gratis en menos de 2 minutos:

- **Netlify Drop**: entra a [app.netlify.com/drop](https://app.netlify.com/drop) y arrastra la carpeta `inventario-apps`. Obtendrás un enlace `https://...netlify.app`.
- **GitHub Pages**: sube esta carpeta a un repositorio de GitHub y activa *Settings → Pages*.

Luego abre `ventas.html` desde tu teléfono y selecciona **Agregar a pantalla de inicio** para usarla como app instalada.

---

## Estructura de archivos

```text
inventario-apps/
├── index.html          # Portada para abrir ambas apps
├── inventario.html     # App 1: Gestión de inventario y precios
├── ventas.html         # App 2: Escáner POS, rebajas y etiquetas QR/barras
├── css/
│   └── styles.css      # Estilos compartidos responsive + impresión
├── js/
│   ├── config.js       # Cliente Google Sheets + modo demo local
│   ├── inventario.js   # Lógica App 1
│   └── ventas.js       # Lógica App 2 (cámara, rebajas, QR/barras)
└── backend/
    └── Codigo.gs       # Backend para pegar en Google Apps Script
```
