/**
 * Lógica del popup de FocusTasks.
 * El temporizador vive en background.js (service worker); aquí solo se
 * refleja su estado y se envían comandos. Las tareas se leen/escriben
 * directamente en chrome.storage.local. Las preferencias de idioma y tema
 * también se persisten ahí y se aplican con el módulo i18n.js.
 */

const { t, getDefaultLanguage, getDefaultTheme } = self.FocusTasksI18n;

// ---------- Referencias al DOM ----------

const htmlEl = document.documentElement;
const appEl = document.getElementById("app");

const tabBtnTimer = document.getElementById("tabBtnTimer");
const tabBtnTasks = document.getElementById("tabBtnTasks");
const tabBtnOptions = document.getElementById("tabBtnOptions");
const panelTimer = document.getElementById("panelTimer");
const panelTasks = document.getElementById("panelTasks");
const panelOptions = document.getElementById("panelOptions");

const modeBadge = document.getElementById("modeBadge");
const statusText = document.getElementById("statusText");
const timerDisplay = document.getElementById("timerDisplay");
const btnPlayPause = document.getElementById("btnPlayPause");
const iconPlay = document.getElementById("iconPlay");
const iconPause = document.getElementById("iconPause");
const btnReset = document.getElementById("btnReset");
const btnSwitchMode = document.getElementById("btnSwitchMode");
const btnMinus1 = document.getElementById("btnMinus1");
const btnMinus5 = document.getElementById("btnMinus5");
const btnPlus1 = document.getElementById("btnPlus1");
const btnPlus5 = document.getElementById("btnPlus5");
const notificationSound = document.getElementById("notificationSound");

const langBtnEn = document.getElementById("langBtnEn");
const langBtnEs = document.getElementById("langBtnEs");
const btnThemeToggle = document.getElementById("btnThemeToggle");
const notificationModeSelect = document.getElementById("notificationModeSelect");
const statTodayValue = document.getElementById("statTodayValue");
const statTotalValue = document.getElementById("statTotalValue");

const taskForm = document.getElementById("taskForm");
const taskInput = document.getElementById("taskInput");
const btnAddTask = document.getElementById("btnAddTask");
const taskList = document.getElementById("taskList");
const emptyState = document.getElementById("emptyState");
const btnClearCompleted = document.getElementById("btnClearCompleted");

const focusDurationInput = document.getElementById("focusDurationInput");
const breakDurationInput = document.getElementById("breakDurationInput");
const soundVolumeSlider = document.getElementById("soundVolumeSlider");
const soundVolumeValue = document.getElementById("soundVolumeValue");

let refreshIntervalId = null;
let isAddingTask = false;
let currentLanguage = getDefaultLanguage();
let currentTheme = getDefaultTheme();
let currentNotificationMode = "system";
let currentSoundVolume = 1;
let lastTimerState = null;
let isEditingTimerDisplay = false;
let invalidTimeMessageTimeoutId = null;
let skipNextTimeCommit = false;

// ---------- Preferencias (idioma y tema) ----------

async function loadPreferences() {
  const stored = await chrome.storage.local.get({
    language: getDefaultLanguage(),
    theme: getDefaultTheme(),
    notificationMode: "system",
    soundVolume: 1,
  });
  currentLanguage = stored.language;
  currentTheme = stored.theme;
  // Solo quedan dos modos válidos ("system"/"none"); cualquier otro valor
  // guardado antes (por ejemplo el retirado "fullscreen") cae al default.
  currentNotificationMode = stored.notificationMode === "none" ? "none" : "system";
  currentSoundVolume = clampSoundVolume(stored.soundVolume);
  applyTheme(currentTheme);
  applyI18n(currentLanguage);
  applySoundVolume(currentSoundVolume);
  notificationModeSelect.value = currentNotificationMode;
}

function applyTheme(theme) {
  currentTheme = theme;
  htmlEl.dataset.theme = theme;
  const nextThemeKey = theme === "dark" ? "themeToggleToLight" : "themeToggleToDark";
  btnThemeToggle.setAttribute("aria-label", t(nextThemeKey, currentLanguage));
  btnThemeToggle.title = t(nextThemeKey, currentLanguage);
}

function applyI18n(lang) {
  currentLanguage = lang;
  htmlEl.lang = lang;

  langBtnEn.classList.toggle("active", lang === "en");
  langBtnEs.classList.toggle("active", lang === "es");

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n, lang);
  });

  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.dataset.i18nAria;
    const replacements = el.dataset.minutes ? { n: el.dataset.minutes } : undefined;
    const text = t(key, lang, replacements);
    el.setAttribute("aria-label", text);
    if (el.hasAttribute("title") || el.tagName === "BUTTON") {
      el.title = text;
    }
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder, lang);
  });

  document.querySelectorAll("[data-i18n-alt]").forEach((el) => {
    el.alt = t(el.dataset.i18nAlt, lang);
  });

  // Reflejar el idioma en textos generados dinámicamente.
  if (lastTimerState) renderTimerState(lastTimerState);
  refreshTaskAriaLabels();
}

async function savePreference(key, value) {
  await chrome.storage.local.set({ [key]: value });
}

langBtnEn.addEventListener("click", async () => {
  applyI18n("en");
  await savePreference("language", "en");
});

langBtnEs.addEventListener("click", async () => {
  applyI18n("es");
  await savePreference("language", "es");
});

btnThemeToggle.addEventListener("click", async () => {
  const nextTheme = currentTheme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  await savePreference("theme", nextTheme);
});

notificationModeSelect.addEventListener("change", async () => {
  currentNotificationMode = notificationModeSelect.value;
  await savePreference("notificationMode", currentNotificationMode);
});

// ---------- Navegación por pestañas ----------

function showTab(tab) {
  const isTimer = tab === "timer";
  const isTasks = tab === "tasks";
  const isOptions = tab === "options";

  panelTimer.classList.toggle("hidden", !isTimer);
  panelTasks.classList.toggle("hidden", !isTasks);
  panelOptions.classList.toggle("hidden", !isOptions);

  tabBtnTimer.classList.toggle("active", isTimer);
  tabBtnTasks.classList.toggle("active", isTasks);
  tabBtnOptions.classList.toggle("active", isOptions);

  tabBtnTimer.setAttribute("aria-selected", String(isTimer));
  tabBtnTasks.setAttribute("aria-selected", String(isTasks));
  tabBtnOptions.setAttribute("aria-selected", String(isOptions));
}

tabBtnTimer.addEventListener("click", () => showTab("timer"));
tabBtnTasks.addEventListener("click", () => showTab("tasks"));
tabBtnOptions.addEventListener("click", () => showTab("options"));

// ---------- Comunicación con el service worker ----------

function sendTimerMessage(message) {
  return chrome.runtime.sendMessage(message);
}

function formatTime(totalSeconds) {
  const safeSeconds = Math.max(0, totalSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function renderTimerState(state) {
  lastTimerState = state;
  const isBreak = state.mode === "break";
  appEl.dataset.mode = state.mode;
  modeBadge.textContent = t(isBreak ? "modeBreak" : "modeFocus", currentLanguage);
  if (!isEditingTimerDisplay) {
    timerDisplay.value = formatTime(state.remainingSeconds);
  }

  const isRunning = state.timerStatus === "running";
  iconPlay.classList.toggle("hidden", isRunning);
  iconPause.classList.toggle("hidden", !isRunning);
  const playPauseKey = isRunning ? "pause" : "play";
  btnPlayPause.setAttribute("aria-label", t(playPauseKey, currentLanguage));
  btnPlayPause.title = t(playPauseKey, currentLanguage);

  // El tiempo solo se puede editar a mano mientras el timer no está corriendo.
  timerDisplay.disabled = isRunning;

  if (state.timerStatus === "running") {
    statusText.textContent = t(isBreak ? "statusRunningBreak" : "statusRunningFocus", currentLanguage);
  } else if (state.timerStatus === "paused") {
    statusText.textContent = t("statusPaused", currentLanguage);
  } else if (state.remainingSeconds === 0) {
    statusText.textContent = t(isBreak ? "statusFinishedBreak" : "statusFinishedFocus", currentLanguage);
  } else {
    statusText.textContent = t("statusReady", currentLanguage);
  }

  manageLocalTicker(state);
}

/**
 * Mientras el timer corre, refrescamos el display cada segundo en el popup
 * para que se vea fluido. La verdad sigue en el service worker (endAt).
 */
function manageLocalTicker(state) {
  clearInterval(refreshIntervalId);
  refreshIntervalId = null;

  if (state.timerStatus !== "running") return;

  refreshIntervalId = setInterval(async () => {
    const freshState = await sendTimerMessage({ type: "GET_TIMER_STATE" });
    renderTimerState(freshState);
  }, 1000);
}

async function loadTimerState() {
  const state = await sendTimerMessage({ type: "GET_TIMER_STATE" });
  renderTimerState(state);

  if (state.justFinished) {
    playNotificationSoundIfSystemMode(state.notificationMode);
    await sendTimerMessage({ type: "CLEAR_JUST_FINISHED" });
  }
}

/**
 * El beep local solo debe sonar en el modo "system"; en "none" no debe
 * haber ningún aviso sonoro ni visual.
 */
function playNotificationSoundIfSystemMode(notificationMode) {
  if (notificationMode !== "system") return;
  notificationSound.volume = currentSoundVolume;
  notificationSound.currentTime = 0;
  notificationSound.play().catch(() => {
    // Reproducción bloqueada por el navegador; la notificación de Chrome
    // ya informó al usuario, así que no es crítico.
  });
}

btnPlayPause.addEventListener("click", async () => {
  await syncPendingTimeEdit();
  const state = await sendTimerMessage({ type: "GET_TIMER_STATE" });
  const nextMessage = state.timerStatus === "running" ? "PAUSE_TIMER" : "START_TIMER";
  const updated = await sendTimerMessage({ type: nextMessage });
  renderTimerState(updated);
});

btnReset.addEventListener("click", async () => {
  await syncPendingTimeEdit();
  const updated = await sendTimerMessage({ type: "RESET_TIMER" });
  renderTimerState(updated);
});

btnSwitchMode.addEventListener("click", async () => {
  await syncPendingTimeEdit();
  const state = await sendTimerMessage({ type: "GET_TIMER_STATE" });
  const nextMode = state.mode === "focus" ? "break" : "focus";
  const updated = await sendTimerMessage({ type: "SET_MODE", mode: nextMode });
  renderTimerState(updated);
});

btnMinus1.addEventListener("click", () => adjustTime(-60));
btnMinus5.addEventListener("click", () => adjustTime(-300));
btnPlus1.addEventListener("click", () => adjustTime(60));
btnPlus5.addEventListener("click", () => adjustTime(300));

async function adjustTime(deltaSeconds) {
  await syncPendingTimeEdit();
  const updated = await sendTimerMessage({ type: "ADJUST_TIME", deltaSeconds });
  renderTimerState(updated);
}

// ---------- Edición manual del tiempo ----------

/**
 * Si el display está siendo editado, confirma ese valor (misma lógica que
 * el blur) y espera la respuesta del service worker antes de continuar.
 * Evita una carrera entre el mensaje SET_TIME y la acción del botón
 * (por ejemplo, hacer clic en Play sin salir antes del campo de edición).
 */
async function syncPendingTimeEdit() {
  if (!isEditingTimerDisplay) return;
  isEditingTimerDisplay = false;
  skipNextTimeCommit = true;
  await commitCustomTime(timerDisplay.value);
  timerDisplay.blur();
}

/**
 * Interpreta el texto escrito por el usuario. Acepta "MM:SS" (con hasta 3
 * dígitos de minutos y 2 de segundos válidos, 0-59) o solo minutos ("25").
 * Devuelve el total en segundos, o null si el formato no es válido.
 */
function parseTimeInput(rawValue) {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  const withColon = trimmed.match(/^(\d{1,3}):([0-5]?\d)$/);
  if (withColon) {
    const minutes = parseInt(withColon[1], 10);
    const seconds = parseInt(withColon[2], 10);
    return minutes * 60 + seconds;
  }

  const onlyMinutes = trimmed.match(/^\d{1,4}$/);
  if (onlyMinutes) {
    return parseInt(onlyMinutes[0], 10) * 60;
  }

  return null;
}

/**
 * Feedback visual breve (sin depender de statusText, que el ticker del
 * timer en ejecución podría sobrescribir en el siguiente segundo).
 */
function showInvalidTimeFeedback() {
  clearTimeout(invalidTimeMessageTimeoutId);
  const invalidLabel = t("invalidTime", currentLanguage);
  timerDisplay.classList.add("invalid");
  timerDisplay.setAttribute("aria-label", invalidLabel);
  invalidTimeMessageTimeoutId = setTimeout(() => {
    timerDisplay.classList.remove("invalid");
    timerDisplay.setAttribute("aria-label", t("editTime", currentLanguage));
  }, 1500);
}

async function commitCustomTime(rawValue) {
  const totalSeconds = parseTimeInput(rawValue);

  if (totalSeconds === null || totalSeconds <= 0) {
    if (lastTimerState) timerDisplay.value = formatTime(lastTimerState.remainingSeconds);
    showInvalidTimeFeedback();
    return;
  }

  const updated = await sendTimerMessage({ type: "SET_TIME", totalSeconds });
  renderTimerState(updated);
}

timerDisplay.addEventListener("focus", () => {
  isEditingTimerDisplay = true;
  timerDisplay.select();
});

timerDisplay.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    timerDisplay.blur();
  } else if (event.key === "Escape") {
    event.preventDefault();
    skipNextTimeCommit = true;
    if (lastTimerState) timerDisplay.value = formatTime(lastTimerState.remainingSeconds);
    timerDisplay.blur();
  }
});

timerDisplay.addEventListener("blur", async () => {
  isEditingTimerDisplay = false;
  if (skipNextTimeCommit) {
    skipNextTimeCommit = false;
    return;
  }
  await commitCustomTime(timerDisplay.value);
});

// El service worker avisa cuando termina un período, incluso si el popup
// estaba abierto en ese instante.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "TIMER_FINISHED") {
    playNotificationSoundIfSystemMode(message.notificationMode);
    loadTimerState();
  }
});

// ---------- Estadísticas de pomodoros ----------

/**
 * Fecha local en formato "YYYY-MM-DD". Debe coincidir con la lógica de
 * getTodayKey() en background.js, que es quien escribe pomodoroStats.
 */
function getTodayKey() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function computeStats(pomodoroStats) {
  const today = pomodoroStats[getTodayKey()] || 0;
  const total = Object.values(pomodoroStats).reduce((sum, count) => sum + count, 0);
  return { today, total };
}

function renderStats(pomodoroStats) {
  const { today, total } = computeStats(pomodoroStats || {});
  statTodayValue.textContent = String(today);
  statTotalValue.textContent = String(total);
}

async function loadStats() {
  const { pomodoroStats } = await chrome.storage.local.get({ pomodoroStats: {} });
  renderStats(pomodoroStats);
}

// ---------- Tareas ----------

async function getTasks() {
  const { tasks } = await chrome.storage.local.get({ tasks: [] });
  return tasks;
}

function saveTasks(tasks) {
  return chrome.storage.local.set({ tasks });
}

function createTaskId() {
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function renderTasks(tasks) {
  taskList.innerHTML = "";

  const hasTasks = tasks.length > 0;
  emptyState.classList.toggle("hidden", hasTasks);
  taskList.classList.toggle("hidden", !hasTasks);

  const hasCompleted = tasks.some((task) => task.completed);
  btnClearCompleted.classList.toggle("hidden", !hasCompleted);

  const sortedTasks = [...tasks].sort((a, b) => a.createdAt - b.createdAt);

  for (const task of sortedTasks) {
    taskList.appendChild(buildTaskElement(task));
  }
}

/** Reaplica los aria-label traducibles de las tareas ya renderizadas. */
function refreshTaskAriaLabels() {
  taskList.querySelectorAll(".task-checkbox").forEach((checkbox) => {
    const isCompleted = checkbox.checked;
    checkbox.setAttribute("aria-label", t(isCompleted ? "markIncomplete" : "markComplete", currentLanguage));
  });
  taskList.querySelectorAll(".task-delete-btn").forEach((btn) => {
    const text = t("deleteTask", currentLanguage);
    btn.setAttribute("aria-label", text);
    btn.title = text;
  });
}

function buildTaskElement(task) {
  const li = document.createElement("li");
  li.className = `task-item${task.completed ? " completed" : ""}`;
  li.dataset.id = task.id;

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "task-checkbox";
  checkbox.checked = task.completed;
  checkbox.setAttribute("aria-label", t(task.completed ? "markIncomplete" : "markComplete", currentLanguage));
  checkbox.addEventListener("change", () => toggleTask(task.id));

  const span = document.createElement("span");
  span.className = "task-text";
  span.textContent = task.text; // textContent evita inyección de HTML

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.className = "task-delete-btn";
  const deleteLabel = t("deleteTask", currentLanguage);
  deleteBtn.setAttribute("aria-label", deleteLabel);
  deleteBtn.title = deleteLabel;
  deleteBtn.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 7h12v2H6zm2 3h8l-1 10H9zM9 4h6l1 2H8z" fill="currentColor"/></svg>';
  deleteBtn.addEventListener("click", () => deleteTask(task.id));

  li.append(checkbox, span, deleteBtn);
  return li;
}

async function loadTasks() {
  const tasks = await getTasks();
  renderTasks(tasks);
}

async function addTask(rawText) {
  const text = rawText.trim();
  if (!text) return;

  const tasks = await getTasks();
  tasks.push({
    id: createTaskId(),
    text,
    completed: false,
    createdAt: Date.now(),
  });
  await saveTasks(tasks);
  renderTasks(tasks);
}

async function toggleTask(id) {
  const tasks = await getTasks();
  const updated = tasks.map((task) =>
    task.id === id ? { ...task, completed: !task.completed } : task
  );
  await saveTasks(updated);
  renderTasks(updated);
}

async function deleteTask(id) {
  const tasks = await getTasks();
  const updated = tasks.filter((task) => task.id !== id);
  await saveTasks(updated);
  renderTasks(updated);
}

async function clearCompletedTasks() {
  const tasks = await getTasks();
  const updated = tasks.filter((task) => !task.completed);
  await saveTasks(updated);
  renderTasks(updated);
}

taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isAddingTask) return; // evita duplicados por doble clic/Enter rápido

  isAddingTask = true;
  btnAddTask.disabled = true;
  try {
    await addTask(taskInput.value);
    taskInput.value = "";
    taskInput.focus();
  } finally {
    isAddingTask = false;
    btnAddTask.disabled = false;
  }
});

btnClearCompleted.addEventListener("click", clearCompletedTasks);

// ---------- Opciones ----------

const MIN_OPTIONS_MINUTES = 1;
const MAX_OPTIONS_MINUTES = 180;

function clampSoundVolume(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 1;
  return Math.min(1, Math.max(0, numeric));
}

function applySoundVolume(volume) {
  currentSoundVolume = clampSoundVolume(volume);
  notificationSound.volume = currentSoundVolume;
  soundVolumeSlider.value = String(Math.round(currentSoundVolume * 100));
  soundVolumeValue.textContent = `${Math.round(currentSoundVolume * 100)}%`;
}

function parseDurationMinutes(rawValue) {
  const minutes = parseInt(String(rawValue).trim(), 10);
  if (!Number.isFinite(minutes)) return null;
  if (minutes < MIN_OPTIONS_MINUTES || minutes > MAX_OPTIONS_MINUTES) return null;
  return minutes;
}

function showInvalidDurationFeedback(input) {
  input.classList.add("invalid");
  input.setAttribute("aria-label", t("invalidDuration", currentLanguage));
  setTimeout(() => {
    input.classList.remove("invalid");
    const labelKey =
      input === focusDurationInput ? "focusDurationLabel" : "breakDurationLabel";
    input.setAttribute("aria-label", t(labelKey, currentLanguage));
  }, 1500);
}

async function loadOptions() {
  const state = await sendTimerMessage({ type: "GET_TIMER_STATE" });
  focusDurationInput.value = String(Math.round(state.focusDuration / 60));
  breakDurationInput.value = String(Math.round(state.breakDuration / 60));
}

async function saveDurationsFromInputs() {
  const focusMinutes = parseDurationMinutes(focusDurationInput.value);
  const breakMinutes = parseDurationMinutes(breakDurationInput.value);

  if (focusMinutes === null) {
    showInvalidDurationFeedback(focusDurationInput);
    return;
  }
  if (breakMinutes === null) {
    showInvalidDurationFeedback(breakDurationInput);
    return;
  }

  const updated = await sendTimerMessage({
    type: "SET_DURATIONS",
    focusMinutes,
    breakMinutes,
  });
  focusDurationInput.value = String(Math.round(updated.focusDuration / 60));
  breakDurationInput.value = String(Math.round(updated.breakDuration / 60));
  renderTimerState(updated);
}

focusDurationInput.addEventListener("change", saveDurationsFromInputs);
breakDurationInput.addEventListener("change", saveDurationsFromInputs);

focusDurationInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    focusDurationInput.blur();
  }
});

breakDurationInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    breakDurationInput.blur();
  }
});

soundVolumeSlider.addEventListener("input", async () => {
  const volume = clampSoundVolume(Number(soundVolumeSlider.value) / 100);
  applySoundVolume(volume);
  await savePreference("soundVolume", volume);
});

// Si las tareas o las estadísticas cambian desde otro contexto (por ejemplo,
// el service worker incrementando pomodoroStats al terminar un foco),
// mantenemos el popup sincronizado sin necesidad de mensajería explícita.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes.tasks) {
    renderTasks(changes.tasks.newValue || []);
  }
  if (changes.pomodoroStats) {
    renderStats(changes.pomodoroStats.newValue || {});
  }
});

// ---------- Inicialización ----------

async function init() {
  await loadPreferences();
  await loadTimerState();
  await loadTasks();
  await loadStats();
  await loadOptions();
}

init();
