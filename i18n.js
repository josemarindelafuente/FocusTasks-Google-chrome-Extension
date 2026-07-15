/**
 * Módulo de internacionalización de FocusTasks.
 * Se carga como script clásico tanto en el popup (<script src="i18n.js">)
 * como en el service worker (importScripts("i18n.js")), por eso se expone
 * a través de "self" en vez de usar módulos ES.
 */

(function () {
  const LANGUAGES = ["en", "es"];
  const THEMES = ["light", "dark"];
  const DEFAULT_LANGUAGE = "en";

  const STRINGS = {
    en: {
      tabTimer: "Timer",
      tabTasks: "Tasks",
      tabOptions: "Options",
      sectionsAria: "Sections",

      logoAlt: "FocusTasks logo",
      optionsTitle: "Settings",
      focusDurationLabel: "Focus duration (minutes)",
      breakDurationLabel: "Break duration (minutes)",
      durationHint: "Applied on reset or mode switch.",
      soundVolumeLabel: "Notification sound volume",
      volumeHint: "Only affects the sound in the popup.",
      invalidDuration: "Duration must be between 1 and 180 minutes.",

      modeFocus: "Focus",
      modeBreak: "Break",

      statusReady: "Ready to start",
      statusRunningFocus: "Focusing...",
      statusRunningBreak: "Taking a break...",
      statusPaused: "Paused",
      statusFinishedFocus: "Focus session finished!",
      statusFinishedBreak: "Break finished!",

      play: "Start timer",
      pause: "Pause timer",
      reset: "Reset timer",
      switchMode: "Switch mode",
      subtractMinutes: "Subtract {n} minute(s)",
      addMinutes: "Add {n} minute(s)",
      editTime: "Edit time (MM:SS)",
      invalidTime: "Invalid time, reverted to the previous value.",

      taskPlaceholder: "Write a task...",
      addTask: "Add task",
      emptyTasks: "No tasks yet. Add your first one!",
      clearCompleted: "Delete completed tasks",
      markComplete: "Mark as completed",
      markIncomplete: "Mark as pending",
      deleteTask: "Delete task",

      notifFocusTitle: "Focus session finished!",
      notifFocusMessage: "Time to take a break.",
      notifBreakTitle: "Break finished!",
      notifBreakMessage: "Time to get back to focus.",

      languageGroupAria: "Language",
      themeToggleToLight: "Switch to light theme",
      themeToggleToDark: "Switch to dark theme",

      notifyModeLabel: "When the timer finishes:",
      notifyModeSystem: "System notification",
      notifyModeNone: "No notification",

      statsToday: "Today",
      statsTotal: "Total",
      statsSectionAria: "Completed pomodoros",
    },
    es: {
      tabTimer: "Temporizador",
      tabTasks: "Tareas",
      tabOptions: "Opciones",
      sectionsAria: "Secciones",

      logoAlt: "Logo de FocusTasks",
      optionsTitle: "Configuración",
      focusDurationLabel: "Duración de concentración (minutos)",
      breakDurationLabel: "Duración de descanso (minutos)",
      durationHint: "Se aplica al reiniciar o cambiar de modo.",
      soundVolumeLabel: "Volumen del sonido de notificación",
      volumeHint: "Solo afecta el sonido dentro del popup.",
      invalidDuration: "La duración debe estar entre 1 y 180 minutos.",

      modeFocus: "Concentración",
      modeBreak: "Descanso",

      statusReady: "Listo para empezar",
      statusRunningFocus: "Concentrándote...",
      statusRunningBreak: "Descansando...",
      statusPaused: "En pausa",
      statusFinishedFocus: "¡Concentración terminada!",
      statusFinishedBreak: "¡Descanso terminado!",

      play: "Iniciar temporizador",
      pause: "Pausar temporizador",
      reset: "Reiniciar temporizador",
      switchMode: "Cambiar de modo",
      subtractMinutes: "Restar {n} minuto(s)",
      addMinutes: "Sumar {n} minuto(s)",
      editTime: "Editar tiempo (MM:SS)",
      invalidTime: "Tiempo inválido, se restauró el valor anterior.",

      taskPlaceholder: "Escribe una tarea...",
      addTask: "Agregar tarea",
      emptyTasks: "No hay tareas todavía. ¡Agrega la primera!",
      clearCompleted: "Eliminar tareas completadas",
      markComplete: "Marcar como completada",
      markIncomplete: "Marcar como pendiente",
      deleteTask: "Eliminar tarea",

      notifFocusTitle: "¡Concentración terminada!",
      notifFocusMessage: "Es hora de tomar un descanso.",
      notifBreakTitle: "¡Descanso terminado!",
      notifBreakMessage: "Es hora de volver a concentrarse.",

      languageGroupAria: "Idioma",
      themeToggleToLight: "Cambiar a tema claro",
      themeToggleToDark: "Cambiar a tema oscuro",

      notifyModeLabel: "Cuando el temporizador termine:",
      notifyModeSystem: "Notificación del sistema",
      notifyModeNone: "Sin notificación",

      statsToday: "Hoy",
      statsTotal: "Total",
      statsSectionAria: "Pomodoros completados",
    },
  };

  /** Traduce una clave, con interpolación simple de {n} y fallback a inglés. */
  function t(key, lang, replacements) {
    const dict = STRINGS[lang] || STRINGS[DEFAULT_LANGUAGE];
    let text = dict[key] ?? STRINGS[DEFAULT_LANGUAGE][key] ?? key;
    if (replacements) {
      for (const [placeholder, value] of Object.entries(replacements)) {
        text = text.replace(`{${placeholder}}`, value);
      }
    }
    return text;
  }

  /** Idioma inferido del navegador/sistema en el primer arranque. */
  function getDefaultLanguage() {
    const browserLang = (typeof navigator !== "undefined" && navigator.language) || "en";
    return browserLang.toLowerCase().startsWith("es") ? "es" : "en";
  }

  /** Tema inferido del sistema en el primer arranque. */
  function getDefaultTheme() {
    if (typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  self.FocusTasksI18n = {
    LANGUAGES,
    THEMES,
    DEFAULT_LANGUAGE,
    t,
    getDefaultLanguage,
    getDefaultTheme,
  };
})();
