/**
 * Service worker de FocusTasks.
 * Es la única fuente de verdad del temporizador: guarda "endAt" (timestamp de
 * finalización) en chrome.storage.local y usa chrome.alarms para seguir
 * contando aunque el popup esté cerrado. El popup solo lee/recalcula estado
 * y envía comandos.
 */

importScripts("i18n.js");
const { t, getDefaultLanguage } = self.FocusTasksI18n;

const ALARM_NAME = "focusTasks-timer";

const MODE = {
  FOCUS: "focus",
  BREAK: "break",
};

const STATUS = {
  IDLE: "idle",
  RUNNING: "running",
  PAUSED: "paused",
};

const DEFAULT_STATE = {
  focusDuration: 25 * 60,
  breakDuration: 5 * 60,
  mode: MODE.FOCUS,
  remainingSeconds: 25 * 60,
  timerStatus: STATUS.IDLE,
  endAt: null,
  justFinished: null, // { mode } cuando termina un período, se limpia al leerlo desde el popup
  language: getDefaultLanguage(),
  notificationMode: "system", // "system" | "none"
  soundVolume: 1, // 0.0 – 1.0, volumen del beep local en el popup
};

const MIN_DURATION_SECONDS = 60; // piso para los botones ±1/±5 minutos
const MIN_CUSTOM_DURATION_SECONDS = 1; // piso para el tiempo escrito a mano (puede ser menor a 1 minuto)
const MAX_DURATION_SECONDS = 180 * 60; // 3 horas, límite razonable para un período

// ---------- Almacenamiento ----------

function getState() {
  return chrome.storage.local.get(DEFAULT_STATE);
}

function setState(partial) {
  return chrome.storage.local.set(partial);
}

async function ensureDefaults() {
  const stored = await chrome.storage.local.get(null);
  const missingKeys = Object.keys(DEFAULT_STATE).filter(
    (key) => !(key in stored)
  );
  if (missingKeys.length > 0) {
    const defaultsToApply = {};
    for (const key of missingKeys) defaultsToApply[key] = DEFAULT_STATE[key];
    await setState(defaultsToApply);
  }
  if (!("tasks" in stored)) {
    await chrome.storage.local.set({ tasks: [] });
  }
  if (!("pomodoroStats" in stored)) {
    await chrome.storage.local.set({ pomodoroStats: {} });
  }
}

// ---------- Estadísticas de pomodoros ----------

/** Fecha local en formato "YYYY-MM-DD", usada como clave del día actual. */
function getTodayKey() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Incrementa el contador del día actual. Solo se llama para sesiones de
 * Concentración que terminan de forma natural (ver finishPeriod).
 */
async function recordCompletedFocusSession() {
  const { pomodoroStats } = await chrome.storage.local.get({ pomodoroStats: {} });
  const todayKey = getTodayKey();
  pomodoroStats[todayKey] = (pomodoroStats[todayKey] || 0) + 1;
  await chrome.storage.local.set({ pomodoroStats });
}

// ---------- Lógica del temporizador ----------

function durationForMode(state, mode) {
  return mode === MODE.BREAK ? state.breakDuration : state.focusDuration;
}

/** Recalcula remainingSeconds a partir de endAt si el timer está corriendo. */
function recomputeRemaining(state) {
  if (state.timerStatus !== STATUS.RUNNING || !state.endAt) {
    return state.remainingSeconds;
  }
  const secondsLeft = Math.round((state.endAt - Date.now()) / 1000);
  return Math.max(secondsLeft, 0);
}

async function getSyncedState() {
  const state = await getState();
  const remaining = recomputeRemaining(state);
  if (state.timerStatus === STATUS.RUNNING && remaining <= 0) {
    // La alarma debería haber disparado; si por algún motivo no lo hizo aún,
    // forzamos la finalización para que el popup no muestre 00:00 congelado.
    await finishPeriod(state);
    return getState();
  }
  return { ...state, remainingSeconds: remaining };
}

async function startTimer() {
  const state = await getState();
  const remaining =
    state.remainingSeconds > 0
      ? state.remainingSeconds
      : durationForMode(state, state.mode);
  const endAt = Date.now() + remaining * 1000;

  await setState({
    remainingSeconds: remaining,
    timerStatus: STATUS.RUNNING,
    endAt,
    justFinished: null,
  });

  chrome.alarms.clear(ALARM_NAME);
  chrome.alarms.create(ALARM_NAME, { when: endAt });
}

async function pauseTimer() {
  const state = await getState();
  const remaining = recomputeRemaining(state);
  await chrome.alarms.clear(ALARM_NAME);
  await setState({
    remainingSeconds: remaining,
    timerStatus: STATUS.PAUSED,
    endAt: null,
  });
}

async function resetTimer() {
  const state = await getState();
  await chrome.alarms.clear(ALARM_NAME);
  await setState({
    remainingSeconds: durationForMode(state, state.mode),
    timerStatus: STATUS.IDLE,
    endAt: null,
  });
}

async function setMode(mode) {
  if (mode !== MODE.FOCUS && mode !== MODE.BREAK) return;
  await chrome.alarms.clear(ALARM_NAME);
  const state = await getState();
  await setState({
    mode,
    remainingSeconds: durationForMode(state, mode),
    timerStatus: STATUS.IDLE,
    endAt: null,
  });
}

async function adjustTime(deltaSeconds) {
  const state = await getState();
  const durationKey =
    state.mode === MODE.BREAK ? "breakDuration" : "focusDuration";
  const currentDuration = state[durationKey];
  const newDuration = Math.max(
    MIN_DURATION_SECONDS,
    currentDuration + deltaSeconds
  );

  const updates = { [durationKey]: newDuration };

  if (state.timerStatus === STATUS.RUNNING) {
    const remaining = Math.max(
      MIN_DURATION_SECONDS,
      recomputeRemaining(state) + deltaSeconds
    );
    const endAt = Date.now() + remaining * 1000;
    updates.remainingSeconds = remaining;
    updates.endAt = endAt;
    chrome.alarms.clear(ALARM_NAME);
    chrome.alarms.create(ALARM_NAME, { when: endAt });
  } else {
    // Idle o paused: el tiempo restante mostrado sigue la nueva duración.
    updates.remainingSeconds = newDuration;
  }

  await setState(updates);
}

/**
 * Fija un tiempo exacto escrito a mano por el usuario (reemplaza la duración
 * del modo actual). A diferencia de los botones ±1/±5, aquí sí se permite
 * un tiempo menor a 1 minuto: el piso es de 1 segundo.
 */
async function setCustomTime(totalSecondsRaw) {
  const state = await getState();
  const durationKey =
    state.mode === MODE.BREAK ? "breakDuration" : "focusDuration";
  const clamped = Math.min(
    MAX_DURATION_SECONDS,
    Math.max(MIN_CUSTOM_DURATION_SECONDS, Math.round(totalSecondsRaw))
  );

  const updates = { [durationKey]: clamped, remainingSeconds: clamped };

  if (state.timerStatus === STATUS.RUNNING) {
    const endAt = Date.now() + clamped * 1000;
    updates.endAt = endAt;
    chrome.alarms.clear(ALARM_NAME);
    chrome.alarms.create(ALARM_NAME, { when: endAt });
  } else {
    updates.endAt = null;
  }

  await setState(updates);
}

/**
 * Actualiza las duraciones por defecto de concentración y descanso.
 * Si el timer no está corriendo, también actualiza remainingSeconds al
 * valor del modo actual para reflejar el nuevo default de inmediato.
 */
async function setDefaultDurations(focusMinutes, breakMinutes) {
  const state = await getState();
  const focusSeconds = Math.min(
    MAX_DURATION_SECONDS,
    Math.max(MIN_DURATION_SECONDS, Math.round(focusMinutes) * 60)
  );
  const breakSeconds = Math.min(
    MAX_DURATION_SECONDS,
    Math.max(MIN_DURATION_SECONDS, Math.round(breakMinutes) * 60)
  );

  const updates = {
    focusDuration: focusSeconds,
    breakDuration: breakSeconds,
  };

  if (state.timerStatus !== STATUS.RUNNING) {
    const merged = { ...state, ...updates };
    updates.remainingSeconds = durationForMode(merged, state.mode);
  }

  await setState(updates);
}

async function finishPeriod(stateBeforeFinish) {
  const state = stateBeforeFinish || (await getState());
  await chrome.alarms.clear(ALARM_NAME);
  await setState({
    remainingSeconds: 0,
    timerStatus: STATUS.IDLE,
    endAt: null,
    justFinished: { mode: state.mode },
  });

  const isFocus = state.mode === MODE.FOCUS;
  const lang = state.language || getDefaultLanguage();
  // Cualquier valor guardado que no sea "none" (incluido el antiguo modo
  // "fullscreen", ya retirado) recae en el comportamiento por defecto.
  const notificationMode = state.notificationMode === "none" ? "none" : "system";

  if (isFocus) {
    await recordCompletedFocusSession();
  }

  if (notificationMode === "system") {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: t(isFocus ? "notifFocusTitle" : "notifBreakTitle", lang),
      message: t(isFocus ? "notifFocusMessage" : "notifBreakMessage", lang),
      priority: 2,
    });
  }
  // notificationMode === "none": no se muestra nada, solo se detiene el timer.

  // Avisar a popups abiertos para que reproduzcan el sonido y actualicen la UI.
  chrome.runtime
    .sendMessage({ type: "TIMER_FINISHED", mode: state.mode, notificationMode })
    .catch(() => {
      // No hay popup abierto para recibir el mensaje; no es un error.
    });
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const state = await getState();
  await finishPeriod(state);
});

chrome.runtime.onInstalled.addListener(() => {
  ensureDefaults();
});

chrome.runtime.onStartup.addListener(() => {
  ensureDefaults();
});

// ---------- Mensajería con el popup ----------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message).then(sendResponse);
  return true; // respuesta asíncrona
});

async function handleMessage(message) {
  await ensureDefaults();

  switch (message?.type) {
    case "GET_TIMER_STATE":
      return getSyncedState();
    case "START_TIMER":
      await startTimer();
      return getSyncedState();
    case "PAUSE_TIMER":
      await pauseTimer();
      return getSyncedState();
    case "RESET_TIMER":
      await resetTimer();
      return getSyncedState();
    case "SET_MODE":
      await setMode(message.mode);
      return getSyncedState();
    case "ADJUST_TIME":
      await adjustTime(message.deltaSeconds);
      return getSyncedState();
    case "SET_TIME":
      await setCustomTime(message.totalSeconds);
      return getSyncedState();
    case "SET_DURATIONS":
      await setDefaultDurations(message.focusMinutes, message.breakMinutes);
      return getSyncedState();
    case "CLEAR_JUST_FINISHED":
      await setState({ justFinished: null });
      return getSyncedState();
    default:
      return { error: "Unknown message type" };
  }
}
