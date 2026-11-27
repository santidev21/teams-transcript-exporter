<div align="center">

<img src="icons/icon.svg" width="88" alt="Teams Transcript Exporter icon">

# Teams Transcript Exporter

**Export the transcript of any Microsoft Teams recording to `.txt` — even when the Download button is disabled.**

**Exporta la transcripción de cualquier grabación de Microsoft Teams a `.txt` — aunque el botón Download esté deshabilitado.**

![Firefox](https://img.shields.io/badge/Firefox-115%2B-FF7139?logo=firefoxbrowser&logoColor=white)
![Manifest](https://img.shields.io/badge/Manifest-V2-5b5fc7)
![Vanilla JS](https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?logo=javascript&logoColor=black)
![No tracking](https://img.shields.io/badge/data%20collection-none-2ea44f)

[English](#-english) · [Español](#-español)

</div>

---

## 🇬🇧 English

### Why
If you're not the owner of a Teams meeting, the transcript's **Download** option is greyed out. You can still *read* it in the **Recap → Transcript** panel, but it's a virtualized list: only what's on screen exists in the page, so copy-paste doesn't work.

This extension scrolls through that panel automatically, reads every line as it appears, stitches everything together and gives you a clean text file.

### Features
- 🔍 **Auto-detects** the transcript panel (also inside iframes), with a **manual picker** as fallback.
- 🖱️ **Automatic scrolling** with a live **progress bar** — in the popup, as an on-page card (with Cancel) and as a % badge on the toolbar icon.
- 🧩 **Doesn't lose lines**: each read waits until the panel stops changing, overlaps with the previous one and is aligned by content. If anything can't be aligned, you get a warning instead of a silent gap.
- ⏱️ **Time range filter** — *From* / *To* in `mm:ss`, `h:mm:ss` or plain minutes. Leave one empty for "from X to the end" or "from the start to X".
- ⏸️ **Silence detector** — lists long gaps with one-click *"until here"* / *"from here"* buttons to trim dead time.
- 👥 **Filter by participant**, with how many times each person spoke.
- 📝 **Output options** — timestamps on/off, merge consecutive messages from the same speaker, mark time jumps in the file.
- 👀 **Live preview** and count before exporting · **Download `.txt`** or **Copy** to clipboard.
- 🔒 **100% local**: no servers, no analytics. The text never leaves your browser.

### Install
**Temporary (for testing)**
1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…** and choose `manifest.json` from this folder.
3. Reload your Teams tab (F5).

> Temporary add-ons are removed when Firefox closes. To keep it installed, sign it as *unlisted* on addons.mozilla.org
> (`npx web-ext sign --channel=unlisted --api-key=... --api-secret=...`) or use Firefox Developer Edition / Nightly
> with `xpinstall.signatures.required = false` in `about:config`.

### Usage
1. In Teams web, open the meeting → **Recap** → **Transcript**. **Pause the video** so the panel doesn't auto-scroll.
2. Click the extension icon → **Extract transcript** (choose *Fast / Normal / Safe* speed). You can close the popup while it works.
3. When it says **"complete · no gaps detected"**, set your filters and hit **Download .txt**.

Output example:
```text
[12:45] Antonio Carlos:
Bueno, yo profe.

[13:55] Alexander:
Buenas noches.

[··· 7 min jump (20:15 → 27:40) ···]
```

### Troubleshooting
| Problem | Fix |
|---|---|
| "Extension not loaded on this page" | Reload the Teams tab (F5). |
| Panel not detected | **Select the panel manually** and click on the transcript. |
| "Possible scroll jump" or "entries without text" warning | Extract again using the **Safe** speed. |
| Weird text in the output | **More → Copy diagnostics** and open an issue with it. |

### How it works
```
content.js  → finds the scrollable element with the most "mm:ss" timestamps,
              scrolls it step by step and reads its innerText once it stops changing
parser.js   → turns text into tokens (speaker+time headers / text lines),
              merges each snapshot with the previous one by their overlap
popup.js    → filters (range, speakers), renders the TXT, preview, copy
background  → downloads the file and updates the progress badge
```
It relies on the panel's **text**, not on Teams' CSS classes, so it keeps working when Microsoft changes the UI.

---

## 🇪🇸 Español

### Por qué
Si no eres el propietario de la reunión, la opción **Download** de la transcripción aparece deshabilitada. Igual la puedes *leer* en **Recap → Transcript**, pero es una lista virtualizada: solo existe en la página lo que está en pantalla, así que copiar y pegar no sirve.

Esta extensión recorre ese panel con scroll automático, lee cada línea a medida que aparece, lo une todo y te entrega un archivo de texto limpio.

### Características
- 🔍 **Detecta solo** el panel de transcripción (también dentro de iframes), con **selección manual** como respaldo.
- 🖱️ **Scroll automático** con **barra de progreso** en vivo: en el popup, como tarjeta dentro de la página (con Cancelar) y como % en el icono.
- 🧩 **No pierde líneas**: cada lectura espera a que el panel deje de cambiar, se solapa con la anterior y se alinea por contenido. Si algo no cuadra, te avisa en lugar de dejar un hueco en silencio.
- ⏱️ **Filtro por hora** — *Desde* / *Hasta* en `mm:ss`, `h:mm:ss` o minutos. Deja uno vacío para "desde X hasta el final" o "desde el inicio hasta X".
- ⏸️ **Detector de silencios** — lista los huecos largos con botones *"hasta aquí"* / *"desde aquí"* para recortar tiempos muertos.
- 👥 **Filtro por participante**, con cuántas veces habló cada uno.
- 📝 **Opciones de salida** — marcas de tiempo sí/no, unir mensajes seguidos de la misma persona, marcar saltos de tiempo en el archivo.
- 👀 **Vista previa** y conteo antes de exportar · **Descargar `.txt`** o **Copiar** al portapapeles.
- 🔒 **100% local**: sin servidores ni analítica. El texto nunca sale de tu navegador.

### Instalación
**Temporal (para probar)**
1. Abre `about:debugging#/runtime/this-firefox`
2. **Load Temporary Add-on…** y elige el `manifest.json` de esta carpeta.
3. Recarga la pestaña de Teams (F5).

> Las extensiones temporales se borran al cerrar Firefox. Para dejarla fija, fírmala como *unlisted* en addons.mozilla.org
> (`npx web-ext sign --channel=unlisted --api-key=... --api-secret=...`) o usa Firefox Developer Edition / Nightly
> con `xpinstall.signatures.required = false` en `about:config`.

### Uso
1. En Teams web, abre la reunión → **Recap** → **Transcript**. **Pausa el video** para que el panel no se mueva solo.
2. Clic en el icono → **Extraer transcripción** (velocidad *Rápido / Normal / Seguro*). Puedes cerrar el popup mientras trabaja.
3. Cuando diga **"completa · sin huecos detectados"**, ajusta los filtros y pulsa **Descargar .txt**.

### Problemas comunes
| Problema | Solución |
|---|---|
| "La extensión no está cargada en esta página" | Recarga la pestaña de Teams (F5). |
| No detecta el panel | **Seleccionar el panel manualmente** y haz clic sobre la transcripción. |
| Aviso de "salto de scroll" o "intervenciones sin texto" | Extrae de nuevo con velocidad **Seguro**. |
| Texto raro en el resultado | **Más → Copiar diagnóstico** y abre un issue con eso. |

### Cómo funciona
`content.js` busca el elemento con scroll que tiene más horas `mm:ss`, baja por pasos y lee su `innerText` cuando deja de cambiar. `parser.js` lo convierte en encabezados (nombre + hora) y líneas de texto, y une cada captura con la anterior por su solape. Se basa en el **texto** del panel y no en las clases CSS de Teams, así que sigue funcionando aunque Microsoft cambie la interfaz.

---

<div align="center">

Made by [@santidev21](https://github.com/santidev21) · Not affiliated with Microsoft.
<br>Hecho por [@santidev21](https://github.com/santidev21) · Sin afiliación con Microsoft.

</div>
