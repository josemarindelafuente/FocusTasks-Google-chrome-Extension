# FocusTasks

Extensión de Chrome (Manifest V3) que combina un temporizador de concentración/descanso al estilo Pomodoro con una lista de tareas simple. Todo se guarda localmente con `chrome.storage.local`, sin backend ni frameworks: HTML, CSS y JavaScript puro.

## Estructura de carpetas

```
focusTasks/
├── manifest.json         # Configuración Manifest V3
├── popup.html            # Interfaz del popup (pestañas: Timer / Tasks / Options)
├── popup.css             # Estilos (tema claro/oscuro seleccionable)
├── popup.js              # Lógica de UI: sincroniza timer, tareas y preferencias
├── background.js         # Service worker: fuente de verdad del temporizador
├── i18n.js               # Diccionarios EN/ES y helpers de traducción
├── logo.png              # Logo de la aplicación (mostrado en la pestaña Options)
├── _locales/
│   ├── en/messages.json  # Nombre/descripción de la extensión (Chrome Web Store)
│   └── es/messages.json
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── sounds/
    └── notification.mp3  # Sonido breve al terminar un período
```

## Permisos

| Permiso         | Uso |
|-----------------|-----|
| `storage`       | Guardar tareas, estado del temporizador, preferencias y estadísticas localmente. |
| `alarms`        | Mantener el temporizador activo en segundo plano y avisar al terminar un período. |
| `notifications` | Mostrar una notificación del sistema al finalizar una sesión (si el usuario lo habilita). |

## Instalación (modo desarrollador)

1. Abre Chrome y ve a `chrome://extensions`.
2. Activa el interruptor **Modo de desarrollador** (esquina superior derecha).
3. Haz clic en **Cargar extensión sin empaquetar**.
4. Selecciona la carpeta `focusTasks` (esta carpeta, con `manifest.json` en su raíz).
5. El ícono de FocusTasks aparecerá en la barra de extensiones. Fíjalo con el ícono de chincheta para acceso rápido.

No se requiere ningún paso de compilación: los archivos se usan tal cual.

## Funcionamiento

- **Temporizador persistente:** el service worker (`background.js`) es la única fuente de verdad. Al iniciar, calcula `endAt` (marca de tiempo de finalización) y programa una `chrome.alarms.create(...)`. Ese dato se guarda en `chrome.storage.local`, así que aunque el popup se cierre, el temporizador sigue corriendo en segundo plano. Al reabrir el popup, se recalcula el tiempo restante a partir de `endAt`.
- **Fin del período:** cuando la alarma dispara, el service worker detiene el conteo y marca `justFinished` en el estado. Según la preferencia **"Cuando el temporizador termine"** (ver más abajo), además muestra una notificación de Chrome o no muestra nada. El popup (si está abierto) recibe un mensaje para refrescar la UI y, solo en el modo de notificación del sistema, reproducir `sounds/notification.mp3`; si estaba cerrado, lo detecta al abrirse.
- **Modos:** Concentración (25 min por defecto, color violeta) y Descanso (5 min por defecto, color turquesa). Cambiar de modo detiene el timer activo y carga la duración configurada para el nuevo modo.
- **Ajuste de duración:** los botones ±1 y ±5 minutos modifican la duración del modo actual (mínimo 1 minuto). Si el timer está corriendo, el ajuste recalcula `endAt` y reprograma la alarma en caliente.
- **Edición manual del tiempo:** al hacer clic sobre el display `MM:SS` (solo disponible cuando el timer no está corriendo) se puede escribir un tiempo exacto: `12:30`, `0:30` para 30 segundos, o solo `45` para 45 minutos. Se confirma con Enter o al perder el foco, y se cancela con Escape. A diferencia de los botones ±1/±5 (que nunca bajan de 1 minuto), el tiempo escrito a mano puede ser de hasta 1 segundo y hasta 180 minutos; si el formato no es válido o es 0, el display se resalta brevemente en rojo y vuelve al valor anterior. Al confirmar, se envía el mensaje `SET_TIME` al service worker, que guarda ese valor como el tiempo restante (y como duración configurada del modo actual) y el timer puede iniciarse normalmente con ese tiempo, aunque sea menor a 1 minuto. Mientras el timer está en marcha, el campo se deshabilita para evitar ediciones a mitad de la cuenta; al presionar Play justo después de editar, cualquier edición pendiente se confirma antes de iniciar, así que el conteo arranca desde el tiempo especificado a mano. Nota de plataforma: para tiempos muy cortos (menos de 30 segundos) con el popup cerrado, Chrome puede demorar hasta 30 segundos en disparar la notificación de finalización debido a una limitación propia de `chrome.alarms`; con el popup abierto, la extensión detecta el fin del período de forma inmediata sin depender de esa alarma.
- **Tareas:** se guardan como un array en `chrome.storage.local` (`{ id, text, completed, createdAt }`). El texto se inserta con `textContent`, nunca con `innerHTML`, para evitar inyección de HTML. Un flag evita crear tareas duplicadas por doble envío rápido.
- **Pestañas:** el cambio entre "Timer", "Tasks" y "Options" es un simple toggle de clases en el mismo `popup.html`, sin recargar nada.
- **Opciones:** la pestaña "Options" muestra el logo de la aplicación (`logo.png`) y permite configurar las duraciones por defecto de concentración y descanso (1–180 minutos) y el volumen del sonido de notificación (0–100%). Las duraciones se guardan en `focusDuration` y `breakDuration` mediante el mensaje `SET_DURATIONS` al service worker. Si el timer no está corriendo, el tiempo mostrado se actualiza al nuevo valor del modo actual; si está en marcha, el nuevo default se aplica al reiniciar o cambiar de modo. El volumen se guarda en `chrome.storage.local` (`soundVolume`, valor 0.0–1.0) y solo afecta el beep local reproducido en el popup; las notificaciones del sistema de Chrome no tienen volumen configurable desde la extensión.
- **Idioma (EN/ES):** los botones `EN`/`ES` de la cabecera cambian el idioma de toda la interfaz y de las notificaciones. La preferencia se guarda en `chrome.storage.local` (`language`) y se aplica con el módulo [`i18n.js`](i18n.js), que expone `t(key, lang)` para traducir cualquier texto. El service worker también lo carga (`importScripts("i18n.js")`) para traducir el título y el mensaje de la notificación de `chrome.notifications` según el idioma guardado. Si no hay preferencia guardada, se infiere del idioma del navegador.
- **Tema claro/oscuro:** el botón de sol/luna alterna manualmente entre los dos temas, aplicando `data-theme="light"` o `data-theme="dark"` en `<html>` y guardando la preferencia (`theme`) en `chrome.storage.local`. Los colores de cada tema están definidos como variables CSS en [`popup.css`](popup.css). Si el usuario nunca lo cambió, el tema inicial se infiere de `prefers-color-scheme` del sistema.
- **Tipo de notificación al terminar:** debajo de los controles del temporizador hay un selector "Cuando el temporizador termine" con dos opciones, guardadas en `chrome.storage.local` (`notificationMode`):
  - **Notificación del sistema** (por defecto): comportamiento clásico, notificación de `chrome.notifications` + beep si el popup está abierto.
  - **Sin notificación:** el timer se detiene igual, pero no aparece ningún aviso sonoro ni visual.
- **Contador de pomodoros:** debajo del selector de notificación se muestran dos números, "Hoy" y "Total". Solo cuentan las sesiones de **Concentración** que terminan de forma natural (el temporizador llega a 0); los descansos no suman, y si se resetea o se cambia de modo antes de terminar, tampoco se incrementa. Se guardan en `chrome.storage.local` (`pomodoroStats`) como un objeto `{ "YYYY-MM-DD": cantidad }` con la fecha local de cada día; "Hoy" es el valor del día actual y "Total" es la suma de todos los días. Al usar un mapa por fecha, el contador de "Hoy" se reinicia solo al cambiar de día, sin necesidad de una tarea programada a medianoche. El popup se mantiene sincronizado mediante `chrome.storage.onChanged`, igual que con las tareas.

## Reemplazar íconos, logo y sonido

- **Íconos:** reemplaza los archivos en `icons/` manteniendo los mismos nombres y tamaños (`icon16.png`, `icon32.png`, `icon48.png`, `icon128.png`). No es necesario tocar `manifest.json` si conservas los nombres de archivo.
- **Logo:** reemplaza `logo.png` en la raíz del proyecto. Se muestra en la pestaña Options del popup.
- **Sonido:** reemplaza `sounds/notification.mp3` por cualquier archivo `.mp3` corto (idealmente menos de 1 segundo) con el mismo nombre. No hace falta modificar código.

## Añadir un nuevo idioma

Para agregar un idioma adicional a la interfaz:

1. En [`i18n.js`](i18n.js), añade una nueva clave al objeto `STRINGS` (por ejemplo `fr`) con la traducción de todas las claves existentes.
2. Añade el código de idioma a la constante `LANGUAGES`.
3. En [`popup.html`](popup.html), agrega un botón más dentro de `#langToggle` con su propio `data-lang` (por ejemplo `data-lang="fr"`) y conéctalo en `popup.js` igual que `langBtnEn`/`langBtnEs`.
4. Opcionalmente, crea `_locales/fr/messages.json` para que el nombre y la descripción de la extensión también se traduzcan en `chrome://extensions`.

## Mejoras futuras

- Cambio automático entre concentración y descanso al terminar un período (auto-start del siguiente).
- Historial visual de días anteriores (por ejemplo, una mini gráfica de los últimos 7 días), más allá de "Hoy" y "Total".
- Reordenar tareas por arrastrar y soltar, y edición in-line del texto.
- Sincronización entre dispositivos usando `chrome.storage.sync` como alternativa opcional.
- Atajos de teclado (`chrome.commands`) para iniciar/pausar el timer sin abrir el popup.
