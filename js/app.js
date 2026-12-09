/**
 * ====================================================================
 * BRIZO - Organizador Personal, Académico y del Tiempo
 * Lógica Integral de la Aplicación
 * ====================================================================
 */

// --- ESTADO GLOBAL ---
const STORAGE_KEYS = {
  DAILY_TASKS: 'brizo_daily_tasks',
  WEEKLY_GOALS: 'brizo_weekly_goals',
  MONTHLY_GOALS: 'brizo_monthly_goals',
  SUBJECTS: 'brizo_subjects',
  STUDY_BLOCKS: 'brizo_study_blocks',
  UNI_TASKS: 'brizo_uni_tasks',
  ALARMS: 'brizo_alarms',
  CALENDAR_EVENTS: 'brizo_calendar_events',
  SETTINGS: 'brizo_settings',
  TIMER_STATE: 'brizo_timer_state'
};

let state = {
  dailyTasks: [],
  weeklyGoals: [],
  monthlyGoals: [],
  subjects: [],
  studyBlocks: [],
  uniTasks: [],
  alarms: [],
  calendarEvents: [],
  settings: {
    theme: 'light',
    soundEnabled: true,
    desktopNotifications: false
  }
};

// Variable para tracking de notificaciones ya disparadas en el minuto actual
const firedAlertsThisMinute = new Set();
let lastMinuteChecked = -1;

// --- AUDIO SYNTHESIZER (Web Audio API - Cero dependencias externas) ---
let audioCtx = null;
let currentAlarmOscillators = [];

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

// Sonido de campana suave (Ding / Chime)
function playChime() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.15); // A5
    
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    osc.start(now);
    osc.stop(now + 0.8);
  } catch (e) {
    console.warn("Audio not supported or blocked", e);
  }
}

// Alarma sonora rítmica continua / advertencia
function playAlarmSound() {
  stopAlarmSound();
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const beepTimes = [0, 0.25, 0.5, 0.75, 1.2, 1.45, 1.7, 1.95];
    beepTimes.forEach(t => {
      const now = ctx.currentTime + t;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.setValueAtTime(880, now + 0.1);
      
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(now);
      osc.stop(now + 0.2);
      currentAlarmOscillators.push(osc);
    });
  } catch (e) {
    console.warn("Alarm sound error", e);
  }
}

function stopAlarmSound() {
  currentAlarmOscillators.forEach(osc => {
    try { osc.stop(); } catch(e) {}
  });
  currentAlarmOscillators = [];
}

// --- NOTIFICACIONES NATIVAS (ANDROID PWA SERVICE WORKER + ESCRITORIO) ---
function updateAlertsPermissionButton() {
  const btn = document.getElementById('btnEnableBgAlerts');
  if (!btn || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    btn.textContent = '✅ Alertas Activas';
    btn.classList.remove('btn-secondary');
    btn.classList.add('btn-outline');
  } else {
    btn.textContent = '🔔 Activar Alertas';
  }
}

function initDesktopNotifications() {
  updateAlertsPermissionButton();
  if ("Notification" in window) {
    if (Notification.permission === "default") {
      Notification.requestPermission().then(permission => {
        state.settings.desktopNotifications = (permission === "granted");
        saveState();
        updateAlertsPermissionButton();
      }).catch(() => {});
    } else if (Notification.permission === "granted") {
      state.settings.desktopNotifications = true;
    }
  }
  const btnEnable = document.getElementById('btnEnableBgAlerts');
  if (btnEnable) {
    btnEnable.addEventListener('click', () => {
      getAudioContext();
      if ('Notification' in window) {
        Notification.requestPermission().then(perm => {
          state.settings.desktopNotifications = (perm === 'granted');
          saveState();
          updateAlertsPermissionButton();
          if (perm === 'granted') {
            playChime();
            showSystemNotification('Brizo: Alertas Activadas', 'Recibirás notificaciones cuando llegue la hora de tus tareas o alarmas.');
            showToast('¡Notificaciones activadas correctamente!');
          } else {
            showToast('Activa las notificaciones en los ajustes del navegador para recibir avisos en segundo plano.', 'warning');
          }
        });
      }
    });
  }
}

function showSystemNotification(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options = {
    body: body,
    icon: './icon-192.png',
    badge: './icon-192.png',
    vibrate: [400, 150, 400, 150, 600],
    tag: 'brizo-alert-' + Math.floor(Date.now() / 60000),
    renotify: true,
    requireInteraction: true
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then(reg => {
        if (reg && reg.showNotification) {
          return reg.showNotification(title, options);
        }
        throw new Error('No SW showNotification');
      })
      .catch(() => {
        try { new Notification(title, options); } catch (e) {}
      });
  } else {
    try { new Notification(title, options); } catch (e) {}
  }
}

// --- TOAST NOTIFICATIONS IN-APP ---
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/>
      <path d="M12 16v-4"/>
      <path d="M12 8h.01"/>
    </svg>
    <span>${message}</span>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

// --- CARGA Y PERSISTENCIA DE DATOS ---
function loadState() {
  try {
    const daily = localStorage.getItem(STORAGE_KEYS.DAILY_TASKS);
    const weekly = localStorage.getItem(STORAGE_KEYS.WEEKLY_GOALS);
    const monthly = localStorage.getItem(STORAGE_KEYS.MONTHLY_GOALS);
    const subs = localStorage.getItem(STORAGE_KEYS.SUBJECTS);
    const blocks = localStorage.getItem(STORAGE_KEYS.STUDY_BLOCKS);
    const uni = localStorage.getItem(STORAGE_KEYS.UNI_TASKS);
    const alarms = localStorage.getItem(STORAGE_KEYS.ALARMS);
    const calEvents = localStorage.getItem(STORAGE_KEYS.CALENDAR_EVENTS);
    const sett = localStorage.getItem(STORAGE_KEYS.SETTINGS);

    if (daily) state.dailyTasks = JSON.parse(daily);
    if (weekly) state.weeklyGoals = JSON.parse(weekly);
    if (monthly) state.monthlyGoals = JSON.parse(monthly);
    if (subs) state.subjects = JSON.parse(subs);
    if (blocks) state.studyBlocks = JSON.parse(blocks);
    if (uni) state.uniTasks = JSON.parse(uni);
    if (alarms) state.alarms = JSON.parse(alarms);
    if (calEvents) state.calendarEvents = JSON.parse(calEvents);
    if (sett) state.settings = Object.assign(state.settings, JSON.parse(sett));

    // Si está vacío, poblar con datos iniciales estructurados exactamente como solicitó el usuario
    if (state.dailyTasks.length === 0 && state.subjects.length === 0) {
      seedDefaultData();
    }
  } catch (e) {
    console.error("Error loading state", e);
    seedDefaultData();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEYS.DAILY_TASKS, JSON.stringify(state.dailyTasks));
  localStorage.setItem(STORAGE_KEYS.WEEKLY_GOALS, JSON.stringify(state.weeklyGoals));
  localStorage.setItem(STORAGE_KEYS.MONTHLY_GOALS, JSON.stringify(state.monthlyGoals));
  localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(state.subjects));
  localStorage.setItem(STORAGE_KEYS.STUDY_BLOCKS, JSON.stringify(state.studyBlocks));
  localStorage.setItem(STORAGE_KEYS.UNI_TASKS, JSON.stringify(state.uniTasks));
  localStorage.setItem(STORAGE_KEYS.ALARMS, JSON.stringify(state.alarms));
  localStorage.setItem(STORAGE_KEYS.CALENDAR_EVENTS, JSON.stringify(state.calendarEvents));
  localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
}

function seedDefaultData() {
  const todayStr = getTodayISOString();

  state.dailyTasks = [
    {
      id: 'd1',
      title: 'Levantarse',
      startTime: '06:00',
      endTime: '06:00',
      date: todayStr,
      category: 'rutina',
      notify: true,
      repeatDaily: true,
      completed: false
    },
    {
      id: 'd2',
      title: 'Poner la cama',
      startTime: '06:00',
      endTime: '06:05',
      date: todayStr,
      category: 'rutina',
      notify: true,
      repeatDaily: true,
      completed: false
    },
    {
      id: 'd3',
      title: 'Aseo personal & Ducha fría',
      startTime: '06:05',
      endTime: '06:30',
      date: todayStr,
      category: 'salud',
      notify: true,
      repeatDaily: true,
      completed: false
    },
    {
      id: 'd4',
      title: 'Desayuno nutritivo',
      startTime: '06:30',
      endTime: '07:00',
      date: todayStr,
      category: 'rutina',
      notify: true,
      repeatDaily: true,
      completed: false
    },
    {
      id: 'd5',
      title: 'Bloque de Estudio: Programación y Algoritmos',
      startTime: '08:00',
      endTime: '10:00',
      date: todayStr,
      category: 'estudio',
      notify: true,
      repeatDaily: false,
      completed: false
    },
    {
      id: 'd6',
      title: 'Almuerzo & Pausa activa',
      startTime: '12:30',
      endTime: '13:30',
      date: todayStr,
      category: 'rutina',
      notify: true,
      repeatDaily: true,
      completed: false
    },
    {
      id: 'd7',
      title: 'Revisión y avance de Proyectos de Universidad',
      startTime: '15:00',
      endTime: '17:30',
      date: todayStr,
      category: 'estudio',
      notify: true,
      repeatDaily: false,
      completed: false
    }
  ];

  state.subjects = [
    { id: 'sub1', name: 'Programación Avanzada', prof: 'Ing. Morales - Lab 4', color: '#3b82f6' },
    { id: 'sub2', name: 'Cálculo Diferencial', prof: 'Dr. Valenzuela - Aula 102', color: '#10b981' },
    { id: 'sub3', name: 'Bases de Datos', prof: 'Dra. Salazar - Lab 1', color: '#8b5cf6' },
    { id: 'sub4', name: 'Física y Mecánica', prof: 'Prof. Rojas - Aula 205', color: '#f59e0b' }
  ];

  // Bloques de horario semanal de universidad (0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb)
  state.studyBlocks = [
    { id: 'sb1', subjectId: 'sub1', dayOfWeek: 1, startTime: '08:00', endTime: '10:00', notes: 'Estructuras de datos y árboles' },
    { id: 'sb2', subjectId: 'sub2', dayOfWeek: 1, startTime: '10:30', endTime: '12:30', notes: 'Derivadas implícitas' },
    { id: 'sb3', subjectId: 'sub3', dayOfWeek: 2, startTime: '08:00', endTime: '10:00', notes: 'Diseño entidad relación y SQL' },
    { id: 'sb4', subjectId: 'sub4', dayOfWeek: 2, startTime: '14:00', endTime: '16:00', notes: 'Leyes de Newton y cinemática' },
    { id: 'sb5', subjectId: 'sub1', dayOfWeek: 3, startTime: '08:00', endTime: '10:00', notes: 'Taller de programación en vivo' },
    { id: 'sb6', subjectId: 'sub2', dayOfWeek: 4, startTime: '10:30', endTime: '12:30', notes: 'Optimización y problemas de razón de cambio' },
    { id: 'sb7', subjectId: 'sub3', dayOfWeek: 5, startTime: '09:00', endTime: '11:00', notes: 'Laboratorio de consultas complejas' }
  ];

  state.uniTasks = [
    { id: 'ut1', title: 'Implementar Algoritmo Dijkstra en C++', subjectId: 'sub1', type: 'proyecto', dueDate: todayStr, dueTime: '23:59', status: 'en_progreso' },
    { id: 'ut2', title: 'Guía de 20 Ejercicios de Regla de la Cadena', subjectId: 'sub2', type: 'tarea', dueDate: addDaysToISO(todayStr, 2), dueTime: '18:00', status: 'pendiente' },
    { id: 'ut3', title: 'Primer Examen Parcial: Normalización SQL', subjectId: 'sub3', type: 'examen', dueDate: addDaysToISO(todayStr, 5), dueTime: '08:00', status: 'pendiente' }
  ];

  state.weeklyGoals = [
    { id: 'wg1', title: 'Completar 100% de las tareas de la semana', priority: 'alta', completed: false },
    { id: 'wg2', title: 'Leer capítulo 4 de Estructuras de Datos', priority: 'media', completed: false },
    { id: 'wg3', title: 'Practicar 3 sesiones de Pomodoro diarias', priority: 'alta', completed: true }
  ];

  state.monthlyGoals = [
    { id: 'mg1', title: 'Entregar todos los proyectos de primer corte con calificación sobresaliente', priority: 'alta', completed: false },
    { id: 'mg2', title: 'Mantener la rutina matutina completa de 6:00 a.m. sin fallar', priority: 'alta', completed: false }
  ];

  state.alarms = [
    { id: 'al1', time: '06:00', label: 'Despertar & Comenzar el día', days: [1,2,3,4,5], enabled: true },
    { id: 'al2', time: '22:30', label: 'Desconexión y descanso nocturno', days: [0,1,2,3,4,5,6], enabled: true }
  ];

  saveState();
}

// --- UTILIDADES DE FECHA Y TIEMPO ---
function getTodayISOString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDaysToISO(isoStr, days) {
  const [y, m, d] = isoStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatTime12h(time24) {
  if (!time24) return '';
  const [h, m] = time24.split(':').map(Number);
  const period = h >= 12 ? 'p.m.' : 'a.m.';
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

function timeStringToMinutes(timeStr) {
  if (!timeStr) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

const DAYS_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

// --- MOTOR EN TIEMPO REAL: RELOJ DEL DISPOSITIVO Y ADVERTENCIAS AUTOMÁTICAS ---
let activeAlertTask = null;
let lastRenderedDateISO = null;

function updateConnectionStatusUI() {
  const chip = document.getElementById('connectionStatusChip');
  if (!chip) return;
  if (navigator.onLine) {
    chip.className = 'connection-status-chip online';
    chip.textContent = '🟢 En línea';
  } else {
    chip.className = 'connection-status-chip offline';
    chip.textContent = '📴 Sin conexión (Hora del tlf)';
  }
}

let bgTickerWorker = null;

function startLiveEngine() {
  lastRenderedDateISO = getTodayISOString();
  updateConnectionStatusUI();
  window.addEventListener('online', updateConnectionStatusUI);
  window.addEventListener('offline', updateConnectionStatusUI);
  updateLiveClockAndAlerts();

  // Usar Web Worker en segundo plano + setInterval normal para evitar suspensión rápida en segundo plano
  if (window.Worker && window.Blob) {
    try {
      const workerCode = 'setInterval(() => postMessage("tick"), 1000);';
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      bgTickerWorker = new Worker(URL.createObjectURL(blob));
      bgTickerWorker.onmessage = () => {
        updateLiveClockAndAlerts();
      };
    } catch (e) {
      setInterval(updateLiveClockAndAlerts, 1000);
    }
  } else {
    setInterval(updateLiveClockAndAlerts, 1000);
  }

  // Al regresar de segundo plano / desbloquear pantalla, re-evaluar reloj y alarmas de inmediato
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      updateLiveClockAndAlerts();
    }
  });
}

function updateLiveClockAndAlerts() {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const currentSeconds = now.getSeconds();
  const currentMinuteId = now.getHours() * 60 + now.getMinutes();
  
  // Limpiar tracking de alertas al cambiar de minuto
  if (currentMinuteId !== lastMinuteChecked) {
    firedAlertsThisMinute.clear();
    lastMinuteChecked = currentMinuteId;
  }

  // Actualizar visual del reloj con la hora local del teléfono/dispositivo
  const clockEl = document.getElementById('liveClockDisplay');
  const dateEl = document.getElementById('liveDateDisplay');
  
  if (clockEl) {
    const hours = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const hours12 = hours % 12 || 12;
    clockEl.textContent = `${hours12}:${minutes}:${seconds} ${ampm}`;
  }

  if (dateEl) {
    const dayName = DAYS_NAMES[now.getDay()];
    const dateNum = now.getDate();
    const monthName = MONTHS_NAMES[now.getMonth()];
    const year = now.getFullYear();
    dateEl.textContent = `${dayName}, ${dateNum} de ${monthName} de ${year}`;
  }

  const currentTime24 = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const todayISO = getTodayISOString();
  const currentDayOfWeek = now.getDay();

  // Cambio automático de día a medianoche sin necesitar internet
  if (lastRenderedDateISO && todayISO !== lastRenderedDateISO) {
    if (selectedDailyDate === lastRenderedDateISO) selectedDailyDate = todayISO;
    if (selectedCalendarDay === lastRenderedDateISO) selectedCalendarDay = todayISO;
    lastRenderedDateISO = todayISO;
    renderAllViews();
  }

  // 1. EVALUAR ALARMAS PROGRAMADAS
  state.alarms.forEach(alarm => {
    if (alarm.enabled && alarm.time === currentTime24) {
      if (alarm.days.includes(currentDayOfWeek)) {
        const alertKey = `alarm_${alarm.id}_${currentTime24}`;
        if (!firedAlertsThisMinute.has(alertKey)) {
          firedAlertsThisMinute.add(alertKey);
          triggerLiveAlert({
            title: `¡ALARMA: ${alarm.label || 'Horario Programado'}!`,
            taskName: alarm.label || 'Alarma activa',
            timeText: `${formatTime12h(alarm.time)}`,
            isAlarm: true,
            id: alarm.id
          });
        }
      }
    }
  });

  // 2. EVALUAR TAREAS DIARIAS CON HORARIO (ADVERTENCIA EN EL MOMENTO EXACTO)
  const todaysTasks = getTasksForDate(todayISO);
  todaysTasks.forEach(task => {
    if (!task.completed && task.notify !== false) {
      if (task.startTime === currentTime24) {
        const alertKey = `task_${task.id}_${currentTime24}`;
        if (!firedAlertsThisMinute.has(alertKey)) {
          firedAlertsThisMinute.add(alertKey);
          const timeRangeText = task.endTime && task.endTime !== task.startTime 
            ? `${formatTime12h(task.startTime)} - ${formatTime12h(task.endTime)}`
            : `${formatTime12h(task.startTime)}`;

          triggerLiveAlert({
            title: '¡ES MOMENTO DE ACTUAR!',
            taskName: task.title,
            timeText: `Horario: ${timeRangeText}`,
            isAlarm: false,
            taskObj: task
          });
        }
      }
    }
  });

  // 2.5 EVALUAR METAS SEMANALES Y MENSUALES CON FECHA Y HORA
  state.weeklyGoals.concat(state.monthlyGoals).forEach(goal => {
    if (!goal.completed && doesGoalMatchDate(goal, todayISO) && goal.dueTime === currentTime24) {
      const alertKey = `goal_${goal.id}_${todayISO}_${currentTime24}`;
      if (!firedAlertsThisMinute.has(alertKey)) {
        firedAlertsThisMinute.add(alertKey);
        triggerLiveAlert({
          title: '¡META PROGRAMADA PARA CUMPLIR!',
          taskName: goal.title,
          timeText: `${todayISO} • ${formatTime12h(goal.dueTime)}`,
          isAlarm: true
        });
      }
    }
  });

  // 2.6 EVALUAR EVENTOS Y CUMPLEAÑOS DEL CALENDARIO
  state.calendarEvents.forEach(ev => {
    if (doesEventMatchDate(ev, todayISO) && ev.time === currentTime24) {
      const alertKey = `event_${ev.id}_${todayISO}_${currentTime24}`;
      if (!firedAlertsThisMinute.has(alertKey)) {
        firedAlertsThisMinute.add(alertKey);
        const typeLabel = ev.type === 'birthday' ? '🎂 ¡CUMPLEAÑOS HOY!' : '🎉 ¡EVENTO PROGRAMADO!';
        triggerLiveAlert({
          title: typeLabel,
          taskName: ev.title,
          timeText: `${formatTime12h(ev.time)}${ev.notes ? ' • ' + ev.notes : ''}`,
          isAlarm: true
        });
      }
    }
  });

  // 3. ACTUALIZAR BANNER "EN ESTE MOMENTO" EN EL DASHBOARD
  updateCurrentAndNextActivity(todaysTasks, currentMinutes, currentDayOfWeek);
}

// Disparar Advertencia Sonora y Visual Emergente
function triggerLiveAlert(details) {
  activeAlertTask = details;
  
  // Sonido + Vibración en teléfono
  playAlarmSound();
  if ('vibrate' in navigator) {
    try { navigator.vibrate([400, 150, 400, 150, 600]); } catch (e) {}
  }

  // Notificación de escritorio / Android PWA si está permitida
  showSystemNotification(details.title, `${details.taskName} (${details.timeText})`);

  // Banner emergente en la app
  const overlay = document.getElementById('alarmAlertOverlay');
  const titleEl = document.getElementById('alertBannerTitle');
  const taskEl = document.getElementById('alertBannerTask');
  const timeEl = document.getElementById('alertBannerTime');

  if (overlay && taskEl && timeEl && titleEl) {
    titleEl.textContent = details.title;
    taskEl.textContent = details.taskName;
    timeEl.textContent = details.timeText;
    overlay.classList.add('show');
  }
}

function dismissLiveAlert() {
  stopAlarmSound();
  const overlay = document.getElementById('alarmAlertOverlay');
  if (overlay) overlay.classList.remove('show');
  activeAlertTask = null;
}

function snoozeLiveAlert() {
  stopAlarmSound();
  const overlay = document.getElementById('alarmAlertOverlay');
  if (overlay) overlay.classList.remove('show');
  showToast('Recordatorio pospuesto por 5 minutos');
  
  if (activeAlertTask && activeAlertTask.taskObj) {
    const task = activeAlertTask.taskObj;
    setTimeout(() => {
      triggerLiveAlert(activeAlertTask);
    }, 5 * 60 * 1000);
  }
  activeAlertTask = null;
}

function completeActiveAlertTask() {
  stopAlarmSound();
  const overlay = document.getElementById('alarmAlertOverlay');
  if (overlay) overlay.classList.remove('show');

  if (activeAlertTask && activeAlertTask.taskObj) {
    toggleTaskCompleted(activeAlertTask.taskObj.id);
    showToast(`¡Excelente! "${activeAlertTask.taskObj.title}" marcada como hecha.`);
  }
  activeAlertTask = null;
}

// Determinar actividad actual y siguiente para el Dashboard
function updateCurrentAndNextActivity(todaysTasks, currentMinutes, currentDayOfWeek) {
  const currentTitleEl = document.getElementById('dashCurrentTaskTitle');
  const currentTimeEl = document.getElementById('dashCurrentTaskTime');
  const nextPreviewEl = document.getElementById('dashNextTaskPreview');
  if (!currentTitleEl || !currentTimeEl || !nextPreviewEl) return;

  // Filtrar bloques de estudio de hoy
  const todayStudyBlocks = state.studyBlocks.filter(b => b.dayOfWeek === currentDayOfWeek);

  let activeItem = null;
  let nextItem = null;

  // Combinar tareas del día y bloques de estudio
  const allScheduledToday = [];

  todaysTasks.forEach(t => {
    const startMin = timeStringToMinutes(t.startTime);
    const endMin = t.endTime ? Math.max(timeStringToMinutes(t.endTime), startMin + 5) : startMin + 30;
    allScheduledToday.push({
      title: t.title,
      startMin,
      endMin,
      startTime: t.startTime,
      endTime: t.endTime,
      isStudy: false,
      completed: t.completed
    });
  });

  todayStudyBlocks.forEach(b => {
    const subj = state.subjects.find(s => s.id === b.subjectId);
    const startMin = timeStringToMinutes(b.startTime);
    const endMin = timeStringToMinutes(b.endTime);
    allScheduledToday.push({
      title: `Estudio: ${subj ? subj.name : 'Asignatura'}`,
      startMin,
      endMin,
      startTime: b.startTime,
      endTime: b.endTime,
      isStudy: true,
      completed: false
    });
  });

  // Ordenar cronológicamente
  allScheduledToday.sort((a, b) => a.startMin - b.startMin);

  // Buscar actividad que coincida con currentMinutes
  for (const item of allScheduledToday) {
    if (currentMinutes >= item.startMin && currentMinutes < item.endMin && !item.completed) {
      activeItem = item;
      break;
    }
  }

  // Buscar próxima actividad
  for (const item of allScheduledToday) {
    if (item.startMin > currentMinutes && !item.completed) {
      nextItem = item;
      break;
    }
  }

  if (activeItem) {
    currentTitleEl.textContent = activeItem.title;
    const timeFormatted = activeItem.endTime 
      ? `${formatTime12h(activeItem.startTime)} - ${formatTime12h(activeItem.endTime)}` 
      : `Desde las ${formatTime12h(activeItem.startTime)}`;
    currentTimeEl.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"></circle>
        <polyline points="12 6 12 12 16 14"></polyline>
      </svg>
      <span>${timeFormatted}</span>
    `;
  } else {
    currentTitleEl.textContent = "Sin actividad programada en este momento";
    currentTimeEl.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"></circle>
        <polyline points="12 6 12 12 16 14"></polyline>
      </svg>
      <span>Tiempo libre o descanso</span>
    `;
  }

  if (nextItem) {
    const nextTimeStr = formatTime12h(nextItem.startTime);
    nextPreviewEl.innerHTML = `
      <span>Próxima actividad: <strong>${nextItem.title}</strong> (${nextTimeStr})</span>
      <span class="badge badge-primary">Siguiente</span>
    `;
  } else {
    nextPreviewEl.innerHTML = `
      <span>No hay más actividades pendientes para hoy</span>
      <span class="badge badge-success">Día libre</span>
    `;
  }
}

// --- FILTRO Y OBTENCIÓN DE TAREAS ---
function getTasksForDate(dateStr) {
  return state.dailyTasks.filter(t => {
    if (t.repeatDaily) return true;
    return t.date === dateStr;
  }).sort((a, b) => timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime));
}

// Marcar tarea completada/pendiente
function toggleTaskCompleted(taskId) {
  const task = state.dailyTasks.find(t => t.id === taskId);
  if (task) {
    task.completed = !task.completed;
    saveState();
    playChime();
    renderAllViews();
  }
}

function deleteTask(taskId) {
  state.dailyTasks = state.dailyTasks.filter(t => t.id !== taskId);
  saveState();
  renderAllViews();
  showToast('Tarea eliminada');
}

// --- RENDERIZADO GENERAL ---
function renderAllViews() {
  renderDashboard();
  renderDailyTimeline();
  renderCalendar();
  renderStudySection();
  renderToolsSection();
}

// ====================================================================
// 1. DASHBOARD: "TODO EN UNO"
// ====================================================================
function renderDashboard() {
  const todayISO = getTodayISOString();
  const todaysTasks = getTasksForDate(todayISO);
  
  const total = todaysTasks.length;
  const completed = todaysTasks.filter(t => t.completed).length;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  // Actualizar stats
  const statCompletedEl = document.getElementById('statCompletedToday');
  const statPendingUniEl = document.getElementById('statPendingUni');
  const statWeeklyMonthlyEl = document.getElementById('statWeeklyMonthly');
  const statActiveAlarmsEl = document.getElementById('statActiveAlarms');
  const progressPercentEl = document.getElementById('dashProgressPercentage');
  const progressBarEl = document.getElementById('dashProgressBar');

  if (statCompletedEl) statCompletedEl.textContent = `${completed}/${total}`;
  if (statPendingUniEl) {
    const pendingUni = state.uniTasks.filter(u => u.status !== 'completado').length;
    statPendingUniEl.textContent = pendingUni;
  }
  if (statWeeklyMonthlyEl) {
    const goalsCount = state.weeklyGoals.filter(g => !g.completed).length + state.monthlyGoals.filter(m => !m.completed).length;
    statWeeklyMonthlyEl.textContent = goalsCount;
  }
  if (statActiveAlarmsEl) {
    statActiveAlarmsEl.textContent = state.alarms.filter(a => a.enabled).length;
  }

  if (progressPercentEl) progressPercentEl.textContent = `${percentage}%`;
  if (progressBarEl) progressBarEl.style.width = `${percentage}%`;

  // Renderizar resumen cronograma del día en dashboard
  const dashTimeline = document.getElementById('dashTodayTimeline');
  if (dashTimeline) {
    if (todaysTasks.length === 0) {
      dashTimeline.innerHTML = `<div style="text-align: center; padding: 24px; color: var(--text-muted);">No hay tareas programadas para hoy. Haz clic en "Nueva Tarea" para comenzar.</div>`;
    } else {
      const now = new Date();
      const currentMin = now.getHours() * 60 + now.getMinutes();

      dashTimeline.innerHTML = todaysTasks.map(task => {
        const startMin = timeStringToMinutes(task.startTime);
        const endMin = task.endTime ? Math.max(timeStringToMinutes(task.endTime), startMin + 5) : startMin + 30;
        const isNow = currentMin >= startMin && currentMin < endMin && !task.completed;

        const timeStr = task.endTime && task.endTime !== task.startTime
          ? `${formatTime12h(task.startTime)} - ${formatTime12h(task.endTime)}`
          : `${formatTime12h(task.startTime)}`;

        return `
          <div class="timeline-item ${isNow ? 'active-now' : ''} ${task.completed ? 'completed' : ''}">
            <div class="task-checkbox ${task.completed ? 'checked' : ''}" onclick="toggleTaskCompleted('${task.id}')">
              ${task.completed ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
            </div>
            <div class="task-time-range">
              <span>${timeStr}</span>
              ${task.repeatDaily ? '<span class="time-duration">Diario</span>' : ''}
            </div>
            <div class="task-details">
              <div class="task-text">${escapeHtml(task.title)}</div>
              <div class="task-meta">
                <span class="badge badge-primary">${task.category}</span>
                ${isNow ? '<span class="badge badge-success">En curso</span>' : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  // Renderizar bloques de estudio de hoy en dashboard
  const dashStudyBlocks = document.getElementById('dashStudyBlocksToday');
  if (dashStudyBlocks) {
    const currentDayOfWeek = new Date().getDay();
    const todayBlocks = state.studyBlocks.filter(b => b.dayOfWeek === currentDayOfWeek);

    if (todayBlocks.length === 0) {
      dashStudyBlocks.innerHTML = `<div style="padding: 12px; color: var(--text-muted); font-size: 0.88rem;">No tienes bloques de estudio asignados para hoy (${DAYS_NAMES[currentDayOfWeek]}).</div>`;
    } else {
      dashStudyBlocks.innerHTML = todayBlocks.map(block => {
        const subj = state.subjects.find(s => s.id === block.subjectId);
        return `
          <div class="study-block-card" style="border-left-color: ${subj ? subj.color : '#3b82f6'};">
            <div>
              <div style="font-weight: 700; font-size: 0.95rem;">${subj ? escapeHtml(subj.name) : 'Materia'}</div>
              <div style="font-size: 0.8rem; color: var(--text-secondary); margin-top: 2px;">
                ${formatTime12h(block.startTime)} - ${formatTime12h(block.endTime)} • ${escapeHtml(block.notes || (subj ? subj.prof : ''))}
              </div>
            </div>
            <span class="badge" style="background: ${subj ? subj.color + '25' : '#3b82f625'}; color: ${subj ? subj.color : '#3b82f6'};">
              ${formatTime12h(block.startTime)}
            </span>
          </div>
        `;
      }).join('');
    }
  }

  // Renderizar trabajos pendientes de universidad en dashboard
  const dashUniTasks = document.getElementById('dashUniTasksList');
  if (dashUniTasks) {
    const pendingTasks = state.uniTasks.filter(u => u.status !== 'completado').slice(0, 4);
    if (pendingTasks.length === 0) {
      dashUniTasks.innerHTML = `<div style="padding: 12px; color: var(--text-muted); font-size: 0.88rem;">¡Excelente! No tienes entregas universitarias pendientes.</div>`;
    } else {
      dashUniTasks.innerHTML = pendingTasks.map(task => {
        const subj = state.subjects.find(s => s.id === task.subjectId);
        return `
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border);">
            <div style="min-width: 0; flex: 1 1 180px; overflow-wrap: anywhere;">
              <div style="font-weight: 600; font-size: 0.9rem;">${escapeHtml(task.title)}</div>
              <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
                <span style="color: ${subj ? subj.color : '#60a5fa'}; font-weight: 600;">${subj ? escapeHtml(subj.name) : 'Universidad'}</span>
                • Entrega: ${task.dueDate} (${formatTime12h(task.dueTime)})
              </div>
            </div>
            <span class="badge ${task.type === 'examen' ? 'badge-danger' : 'badge-warning'}">${task.type}</span>
          </div>
        `;
      }).join('');
    }
  }
}

// ====================================================================
// 2. TAREAS DIARIAS (CON HORARIO ESPECÍFICO)
// ====================================================================
let selectedDailyDate = getTodayISOString();
let dailyFilterMode = 'all'; // 'all', 'pending', 'done'

function renderDailyTimeline() {
  const datePicker = document.getElementById('dailyDatePicker');
  const dateTitle = document.getElementById('dailySelectedDateText');
  if (datePicker && !datePicker.value) {
    datePicker.value = selectedDailyDate;
  }
  if (dateTitle) {
    dateTitle.textContent = selectedDailyDate === getTodayISOString() ? 'Hoy' : selectedDailyDate;
  }

  const container = document.getElementById('dailyFullTimeline');
  if (!container) return;

  let tasks = getTasksForDate(selectedDailyDate);
  if (dailyFilterMode === 'pending') tasks = tasks.filter(t => !t.completed);
  if (dailyFilterMode === 'done') tasks = tasks.filter(t => t.completed);

  if (tasks.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 36px 20px; color: var(--text-muted);">
        <p style="font-size: 1.05rem; font-weight: 600; margin-bottom: 6px;">No hay tareas registradas para esta fecha o filtro.</p>
        <p style="font-size: 0.88rem;">Usa el botón "+ Agregar Tarea con Horario" para crear tus actividades cronometradas.</p>
      </div>
    `;
    return;
  }

  const now = new Date();
  const isToday = selectedDailyDate === getTodayISOString();
  const currentMin = now.getHours() * 60 + now.getMinutes();

  container.innerHTML = tasks.map(task => {
    const startMin = timeStringToMinutes(task.startTime);
    const endMin = task.endTime ? Math.max(timeStringToMinutes(task.endTime), startMin + 5) : startMin + 30;
    const isNow = isToday && currentMin >= startMin && currentMin < endMin && !task.completed;

    const timeRangeStr = task.endTime && task.endTime !== task.startTime
      ? `${formatTime12h(task.startTime)} - ${formatTime12h(task.endTime)}`
      : `${formatTime12h(task.startTime)}`;

    return `
      <div class="timeline-item ${isNow ? 'active-now' : ''} ${task.completed ? 'completed' : ''}">
        <div class="task-checkbox ${task.completed ? 'checked' : ''}" onclick="toggleTaskCompleted('${task.id}')" title="Marcar completada">
          ${task.completed ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
        </div>
        
        <div class="task-time-range">
          <span>${timeRangeStr}</span>
          ${task.repeatDaily ? '<span class="time-duration">Repite diariamente</span>' : '<span class="time-duration">Día puntual</span>'}
        </div>

        <div class="task-details">
          <div class="task-text">${escapeHtml(task.title)}</div>
          <div class="task-meta">
            <span class="badge badge-primary">${task.category}</span>
            ${task.notify ? '<span title="Advertencia activada">🔔 Alerta activa</span>' : ''}
            ${isNow ? '<span class="badge badge-success">¡En curso ahora!</span>' : ''}
          </div>
        </div>

        <div class="task-actions">
          <button class="btn btn-outline btn-sm" onclick="triggerTestAlertForTask('${task.id}')" title="Probar cómo sonará la advertencia">
            🔔 Probar
          </button>
          <button class="btn btn-danger btn-sm btn-icon" onclick="deleteTask('${task.id}')" title="Eliminar tarea">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            </svg>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function triggerTestAlertForTask(taskId) {
  const task = state.dailyTasks.find(t => t.id === taskId);
  if (task) {
    triggerLiveAlert({
      title: '¡PRUEBA DE ADVERTENCIA: ES MOMENTO!',
      taskName: task.title,
      timeText: `${formatTime12h(task.startTime)} - ${formatTime12h(task.endTime)}`,
      isAlarm: false,
      taskObj: task
    });
  }
}

// ====================================================================
// 3. CALENDARIO INTERACTIVO (DIARIO, SEMANAL, MENSUAL)
// ====================================================================
let currentCalendarDate = new Date();
let selectedCalendarDay = getTodayISOString();

function renderCalendar() {
  const titleEl = document.getElementById('calendarMonthTitle');
  const gridEl = document.getElementById('calendarDaysGrid');
  if (!titleEl || !gridEl) return;

  const year = currentCalendarDate.getFullYear();
  const month = currentCalendarDate.getMonth();

  titleEl.textContent = `${MONTHS_NAMES[month]} ${year}`;

  // Primer día del mes y total de días
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const totalDays = lastDay.getDate();

  // Día de la semana del día 1 (0 es Domingo, convertir a 0=Lunes para formato estándar)
  let startingDay = firstDay.getDay() - 1;
  if (startingDay < 0) startingDay = 6;

  // Días del mes anterior para rellenar
  const prevMonthLastDay = new Date(year, month, 0).getDate();

  let html = '';

  // Celdas del mes anterior
  for (let i = startingDay - 1; i >= 0; i--) {
    const dayNum = prevMonthLastDay - i;
    html += `<div class="cal-day-cell other-month"><span class="day-number">${dayNum}</span></div>`;
  }

  const todayStr = getTodayISOString();

  // Días del mes actual
  for (let d = 1; d <= totalDays; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isToday = (dateStr === todayStr);
    const isSelected = (dateStr === selectedCalendarDay);

    // Indicadores de tareas, estudios, metas y eventos
    const dayObj = new Date(year, month, d);
    const dayWeekNum = dayObj.getDay();
    const dayTasks = state.dailyTasks.filter(t => t.repeatDaily || t.date === dateStr);
    const dayStudy = state.studyBlocks.filter(b => b.dayOfWeek === dayWeekNum);
    const dayWeekly = state.weeklyGoals.filter(g => doesGoalMatchDate(g, dateStr));
    const dayMonthly = state.monthlyGoals.filter(g => doesGoalMatchDate(g, dateStr));
    const dayEvents = state.calendarEvents.filter(ev => doesEventMatchDate(ev, dateStr));
    const dayUniTasks = state.uniTasks.filter(u => u.dueDate === dateStr);

    let dotsHtml = '<div class="cal-dots">';
    if (dayTasks.length > 0 || dayStudy.length > 0) dotsHtml += '<span class="cal-dot cal-dot-daily" title="Tareas o estudio"></span>';
    if (dayWeekly.length > 0) dotsHtml += '<span class="cal-dot cal-dot-weekly" title="Meta semanal"></span>';
    if (dayMonthly.length > 0) dotsHtml += '<span class="cal-dot cal-dot-monthly" title="Meta mensual"></span>';
    if (dayEvents.length > 0) dotsHtml += '<span class="cal-dot cal-dot-event" title="Evento o Cumpleaños"></span>';
    if (dayUniTasks.length > 0) dotsHtml += '<span class="cal-dot cal-dot-study" title="Trabajo/Examen Universidad"></span>';
    dotsHtml += '</div>';

    html += `
      <div class="cal-day-cell ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" onclick="selectCalendarDate('${dateStr}')">
        <span class="day-number">${d}</span>
        ${dotsHtml}
      </div>
    `;
  }

  gridEl.innerHTML = html;
  renderSelectedCalendarDayTasks();
  renderGoalsList();
}

function doesGoalMatchDate(goal, dateStr) {
  if (Array.isArray(goal.selectedDates) && goal.selectedDates.length > 0) {
    return goal.selectedDates.includes(dateStr);
  }
  if (Array.isArray(goal.weekdays) && goal.weekdays.length > 0) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dow = new Date(y, m - 1, d).getDay();
    if (!goal.weekdays.includes(dow)) return false;
    if (goal.startDate && dateStr < goal.startDate) return false;
    if (goal.dueDate && dateStr > goal.dueDate) return false;
    return true;
  }
  return goal.dueDate === dateStr;
}

function doesEventMatchDate(ev, dateStr) {
  if (!ev || !ev.date) return false;
  if (ev.date === dateStr) return true;
  if (ev.repeatYearly) {
    return ev.date.slice(5) === dateStr.slice(5) && dateStr >= ev.date;
  }
  return false;
}

function selectCalendarDate(dateStr) {
  if (selectedCalendarDay === dateStr) {
    // Si ya estaba seleccionado, abrir modal rápido para añadir evento/cumpleaños en esa fecha
    openCalendarEventModal(dateStr);
    return;
  }
  selectedCalendarDay = dateStr;
  renderCalendar();
}

function deleteCalendarEvent(eventId) {
  state.calendarEvents = state.calendarEvents.filter(ev => ev.id !== eventId);
  saveState();
  renderAllViews();
  showToast('Evento eliminado');
}

function renderSelectedCalendarDayTasks() {
  const titleEl = document.getElementById('calSelectedDayTitle');
  const subtitleEl = document.getElementById('calSelectedDaySubtitle');
  const listEl = document.getElementById('calDayTasksList');
  if (!titleEl || !listEl) return;

  const [y, m, d] = selectedCalendarDay.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const dayOfWeek = dateObj.getDay();
  titleEl.textContent = `${DAYS_NAMES[dayOfWeek]} ${d}/${m}/${y}`;
  if (subtitleEl) subtitleEl.textContent = 'Toca de nuevo la fecha o "+ Evento" para agregar cumpleaños/evento';

  const timelineItems = [];

  // 1. Tareas Diarias / Rutinas
  getTasksForDate(selectedCalendarDay).forEach(t => {
    const timeRange = (t.endTime && t.endTime !== t.startTime)
      ? `${formatTime12h(t.startTime)} - ${formatTime12h(t.endTime)}`
      : formatTime12h(t.startTime);
    timelineItems.push({
      sortMin: timeStringToMinutes(t.startTime),
      rowClass: '',
      timeLabel: timeRange,
      badgeHtml: `<span class="badge badge-primary">Rutina</span>`,
      title: escapeHtml(t.title),
      completed: !!t.completed,
      extraText: '',
      leftControl: `<input type="checkbox" ${t.completed ? 'checked' : ''} onchange="toggleTaskCompleted('${t.id}')">`,
      rightAction: ''
    });
  });

  // 2. Bloques de Estudio de Universidad del día correspondiente
  state.studyBlocks.filter(b => b.dayOfWeek === dayOfWeek).forEach(b => {
    const subj = state.subjects.find(s => s.id === b.subjectId);
    timelineItems.push({
      sortMin: timeStringToMinutes(b.startTime),
      rowClass: 'type-study',
      timeLabel: `${formatTime12h(b.startTime)} - ${formatTime12h(b.endTime)}`,
      badgeHtml: `<span class="badge badge-success">📚 Estudio</span>`,
      title: subj ? escapeHtml(subj.name) : 'Bloque de Estudio',
      completed: false,
      extraText: escapeHtml(b.notes || (subj ? subj.prof : '')),
      leftControl: '',
      rightAction: ''
    });
  });

  // 3. Eventos y Cumpleaños
  state.calendarEvents.filter(ev => doesEventMatchDate(ev, selectedCalendarDay)).forEach(ev => {
    const typeEmoji = ev.type === 'birthday' ? '🎂 Cumpleaños' : (ev.type === 'reminder' ? '📌 Recordatorio' : '🎉 Evento');
    timelineItems.push({
      sortMin: timeStringToMinutes(ev.time || '09:00'),
      rowClass: 'type-event',
      timeLabel: formatTime12h(ev.time || '09:00'),
      badgeHtml: `<span class="badge badge-accent">${typeEmoji}</span>`,
      title: escapeHtml(ev.title),
      completed: false,
      extraText: escapeHtml(ev.notes || ''),
      leftControl: '',
      rightAction: `<button type="button" class="btn btn-outline btn-sm btn-icon" style="width:26px;height:26px;" onclick="deleteCalendarEvent('${ev.id}')" title="Eliminar evento">&times;</button>`
    });
  });

  // 4. Metas Semanales y Mensuales programadas para este día
  state.weeklyGoals.filter(g => doesGoalMatchDate(g, selectedCalendarDay)).forEach(g => {
    timelineItems.push({
      sortMin: timeStringToMinutes(g.dueTime || '08:00'),
      rowClass: 'type-goal',
      timeLabel: g.dueTime ? formatTime12h(g.dueTime) : 'Meta del día',
      badgeHtml: `<span class="badge badge-warning">Meta Semanal</span>`,
      title: escapeHtml(g.title),
      completed: !!g.completed,
      extraText: '',
      leftControl: `<input type="checkbox" ${g.completed ? 'checked' : ''} onchange="toggleGoalCompleted('weekly', '${g.id}')">`,
      rightAction: ''
    });
  });

  state.monthlyGoals.filter(g => doesGoalMatchDate(g, selectedCalendarDay)).forEach(g => {
    timelineItems.push({
      sortMin: timeStringToMinutes(g.dueTime || '08:00'),
      rowClass: 'type-goal',
      timeLabel: g.dueTime ? formatTime12h(g.dueTime) : 'Meta del día',
      badgeHtml: `<span class="badge badge-warning">Meta Mensual</span>`,
      title: escapeHtml(g.title),
      completed: !!g.completed,
      extraText: '',
      leftControl: `<input type="checkbox" ${g.completed ? 'checked' : ''} onchange="toggleGoalCompleted('monthly', '${g.id}')">`,
      rightAction: ''
    });
  });

  // 5. Entregas y Exámenes Universitarios
  state.uniTasks.filter(u => u.dueDate === selectedCalendarDay).forEach(u => {
    const subj = state.subjects.find(s => s.id === u.subjectId);
    timelineItems.push({
      sortMin: timeStringToMinutes(u.dueTime || '23:59'),
      rowClass: 'type-uni',
      timeLabel: formatTime12h(u.dueTime || '23:59'),
      badgeHtml: `<span class="badge badge-danger">🎓 ${escapeHtml(u.type)}</span>`,
      title: escapeHtml(u.title),
      completed: u.status === 'completado',
      extraText: subj ? escapeHtml(subj.name) : '',
      leftControl: '',
      rightAction: ''
    });
  });

  if (timelineItems.length === 0) {
    listEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.88rem; padding: 14px 0;">No hay actividades, estudios ni eventos registrados para este día.</div>`;
    return;
  }

  timelineItems.sort((a, b) => a.sortMin - b.sortMin);

  listEl.innerHTML = timelineItems.map(item => `
    <div class="cal-timeline-row ${item.rowClass}">
      <div style="display: flex; align-items: flex-start; gap: 8px; min-width: 0; flex: 1 1 180px; overflow-wrap: anywhere;">
        ${item.leftControl}
        <div style="min-width: 0; flex: 1;">
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 3px;">
            <span class="cal-timeline-time">🕒 ${item.timeLabel}</span>
            ${item.badgeHtml}
          </div>
          <div style="font-size: 0.9rem; font-weight: 700; ${item.completed ? 'text-decoration: line-through; color: var(--text-muted);' : 'color: var(--text-primary);'}">${item.title}</div>
          ${item.extraText ? `<div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">${item.extraText}</div>` : ''}
        </div>
      </div>
      ${item.rightAction ? `<div style="flex-shrink: 0;">${item.rightAction}</div>` : ''}
    </div>
  `).join('');
}

function formatGoalScheduleLabel(g) {
  const parts = [];
  const shortDays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  if (Array.isArray(g.selectedDates) && g.selectedDates.length > 0) {
    if (g.selectedDates.length <= 2) {
      parts.push(`📅 ${g.selectedDates.join(', ')}`);
    } else {
      parts.push(`📅 ${g.selectedDates.length} días (${g.selectedDates[0]} → ${g.selectedDates[g.selectedDates.length - 1]})`);
    }
  } else if (g.dueDate) {
    parts.push(`📅 ${g.dueDate}`);
  }
  if (Array.isArray(g.weekdays) && g.weekdays.length > 0) {
    parts.push(g.weekdays.length === 7 ? 'Todos los días' : g.weekdays.map(d => shortDays[d]).join(', '));
  }
  if (g.dueTime) parts.push(`🕒 ${formatTime12h(g.dueTime)}`);
  return parts.join(' • ');
}

function renderGoalItemHTML(type, g) {
  const schedule = formatGoalScheduleLabel(g);
  return `
    <div class="goal-item">
      <div style="display: flex; align-items: flex-start; gap: 8px; min-width: 0; flex: 1 1 170px;">
        <input type="checkbox" style="margin-top: 3px;" ${g.completed ? 'checked' : ''} onchange="toggleGoalCompleted('${type}', '${g.id}')">
        <div style="min-width: 0; flex: 1;">
          <div style="${g.completed ? 'text-decoration: line-through; color: var(--text-muted);' : ''}">${escapeHtml(g.title)}</div>
          ${schedule ? `<div style="font-size: 0.76rem; color: var(--electric); font-weight: 700; margin-top: 2px;">${schedule}</div>` : ''}
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
        <span class="badge ${g.priority === 'alta' ? 'badge-danger' : 'badge-warning'}">${g.priority}</span>
        <button type="button" class="btn btn-outline btn-sm btn-icon" style="width: 28px; height: 28px;" onclick="deleteGoal('${type}', '${g.id}')" title="Eliminar meta">&times;</button>
      </div>
    </div>
  `;
}

function renderGoalsList() {
  const weeklyEl = document.getElementById('calWeeklyList');
  const monthlyEl = document.getElementById('calMonthlyList');

  if (weeklyEl) {
    if (state.weeklyGoals.length === 0) {
      weeklyEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.85rem;">No hay metas semanales configuradas.</div>`;
    } else {
      weeklyEl.innerHTML = state.weeklyGoals.map(g => renderGoalItemHTML('weekly', g)).join('');
    }
  }

  if (monthlyEl) {
    if (state.monthlyGoals.length === 0) {
      monthlyEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.85rem;">No hay metas mensuales configuradas.</div>`;
    } else {
      monthlyEl.innerHTML = state.monthlyGoals.map(g => renderGoalItemHTML('monthly', g)).join('');
    }
  }
}

function deleteGoal(type, goalId) {
  if (type === 'weekly') {
    state.weeklyGoals = state.weeklyGoals.filter(g => g.id !== goalId);
  } else {
    state.monthlyGoals = state.monthlyGoals.filter(g => g.id !== goalId);
  }
  saveState();
  renderAllViews();
  showToast('Meta eliminada');
}

function toggleGoalCompleted(type, goalId) {
  const list = type === 'weekly' ? state.weeklyGoals : state.monthlyGoals;
  const item = list.find(g => g.id === goalId);
  if (item) {
    item.completed = !item.completed;
    saveState();
    playChime();
    renderAllViews();
  }
}

// ====================================================================
// 4. ESTUDIOS & UNIVERSIDAD (BLOQUES, HORARIO SEMANAL, TRABAJOS)
// ====================================================================
let selectedStudyDayFilter = 'all';

function renderStudySection() {
  // 1. Horario Semanal Timetable Adaptativo
  const timetableEl = document.getElementById('studyWeeklyTimetable');
  if (timetableEl) {
    const todayDayNum = new Date().getDay();
    const daysOrder = (selectedStudyDayFilter === 'all') 
      ? [1, 2, 3, 4, 5, 6, 0] // Lunes a Domingo
      : [parseInt(selectedStudyDayFilter, 10)];

    timetableEl.innerHTML = daysOrder.map(dayNum => {
      const blocks = state.studyBlocks
        .filter(b => b.dayOfWeek === dayNum)
        .sort((a, b) => timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime));

      const isToday = (dayNum === todayDayNum);

      return `
        <div class="study-day-col ${isToday ? 'is-today' : ''}">
          <div class="study-day-header">
            <div class="study-day-title">
              <span>${DAYS_NAMES[dayNum]}</span>
              ${isToday ? '<span class="badge badge-success" style="font-size:0.68rem;">Hoy</span>' : ''}
            </div>
            <span class="study-day-count-badge">
              ${blocks.length === 0 ? 'Sin clases' : (blocks.length === 1 ? '1 bloque' : `${blocks.length} bloques`)}
            </span>
          </div>

          <div style="display: flex; flex-direction: column; gap: 10px;">
            ${blocks.length === 0 ? `
              <div class="study-day-empty">
                <div>☕ Día libre de estudio</div>
                <div style="font-size:0.75rem; color:#94A3B8; margin-top:4px;">No hay bloques asignados</div>
              </div>
            ` : ''}
            ${blocks.map(b => {
              const subj = state.subjects.find(s => s.id === b.subjectId);
              const color = subj ? subj.color : '#0284C7';
              return `
                <div class="study-block-item" style="border-left-color: ${color};">
                  <div class="study-block-top">
                    <div style="display:flex; align-items:center; gap:6px;">
                      <span class="subject-color-dot" style="background:${color};"></span>
                      <span class="study-block-subject">${subj ? escapeHtml(subj.name) : 'Materia'}</span>
                    </div>
                    <button class="study-block-delete-btn" onclick="deleteStudyBlock('${b.id}')" title="Eliminar bloque">&times;</button>
                  </div>
                  <div class="study-block-time-chip">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                      <circle cx="12" cy="12" r="10"></circle>
                      <polyline points="12 6 12 12 16 14"></polyline>
                    </svg>
                    <span>${formatTime12h(b.startTime)} - ${formatTime12h(b.endTime)}</span>
                  </div>
                  ${b.notes || (subj && subj.prof) ? `
                    <div class="study-block-notes">
                      ${escapeHtml(b.notes || subj.prof)}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  // 2. Trabajos de la universidad
  const uniTasksEl = document.getElementById('studyUniTasksFullList');
  if (uniTasksEl) {
    if (state.uniTasks.length === 0) {
      uniTasksEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.88rem; padding: 12px 0;">No hay tareas ni exámenes registrados.</div>`;
    } else {
      uniTasksEl.innerHTML = state.uniTasks.map(task => {
        const subj = state.subjects.find(s => s.id === task.subjectId);
        const isDone = task.status === 'completado';
        return `
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 12px 14px;">
            <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 180px; overflow-wrap: anywhere;">
              <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleUniTaskDone('${task.id}')">
              <div style="min-width: 0; flex: 1;">
                <div style="font-weight: 600; font-size: 0.95rem; ${isDone ? 'text-decoration: line-through; color: var(--text-muted);' : ''}">${escapeHtml(task.title)}</div>
                <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 2px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                  <span class="subject-pill" style="background: ${subj ? subj.color : '#3b82f6'};">${subj ? escapeHtml(subj.name) : 'Materia'}</span>
                  <span>• Fecha límite: ${task.dueDate} (${formatTime12h(task.dueTime)})</span>
                </div>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
              <span class="badge ${task.type === 'examen' ? 'badge-danger' : 'badge-warning'}">${task.type}</span>
              <button class="btn btn-outline btn-sm btn-icon" onclick="deleteUniTask('${task.id}')" title="Eliminar">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="3 6 5 6 21 6"></polyline>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                </svg>
              </button>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  // 3. Lista de asignaturas registradas
  const subjectsEl = document.getElementById('studySubjectsList');
  if (subjectsEl) {
    if (state.subjects.length === 0) {
      subjectsEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.88rem; padding: 12px 0;">No has agregado materias aún.</div>`;
    } else {
      subjectsEl.innerHTML = state.subjects.map(s => `
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px 14px;">
          <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 180px; overflow-wrap: anywhere;">
            <span class="subject-color-dot" style="background: ${s.color}; flex-shrink: 0;"></span>
            <div style="min-width: 0; flex: 1;">
              <div style="font-weight: 700; font-size: 0.92rem;">${escapeHtml(s.name)}</div>
              <div style="font-size: 0.78rem; color: var(--text-muted);">${escapeHtml(s.prof || 'Sin detalles')}</div>
            </div>
          </div>
          <button class="btn btn-outline btn-sm btn-icon" onclick="deleteSubject('${s.id}')" title="Eliminar materia">
            &times;
          </button>
        </div>
      `).join('');
    }
  }

  // Actualizar selects de materias en modales
  updateSubjectSelectOptions();
}

function updateSubjectSelectOptions() {
  const select1 = document.getElementById('uniTaskSubjectSelect');
  const select2 = document.getElementById('blockSubjectSelect');
  const optionsHtml = state.subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');

  if (select1) select1.innerHTML = optionsHtml;
  if (select2) select2.innerHTML = optionsHtml;
}

function toggleUniTaskDone(taskId) {
  const task = state.uniTasks.find(t => t.id === taskId);
  if (task) {
    task.status = (task.status === 'completado') ? 'pendiente' : 'completado';
    saveState();
    playChime();
    renderAllViews();
  }
}

function deleteUniTask(taskId) {
  state.uniTasks = state.uniTasks.filter(t => t.id !== taskId);
  saveState();
  renderAllViews();
}

function deleteStudyBlock(blockId) {
  state.studyBlocks = state.studyBlocks.filter(b => b.id !== blockId);
  saveState();
  renderAllViews();
  showToast('Bloque de estudio eliminado');
}

function deleteSubject(subjectId) {
  state.subjects = state.subjects.filter(s => s.id !== subjectId);
  state.studyBlocks = state.studyBlocks.filter(b => b.subjectId !== subjectId);
  state.uniTasks = state.uniTasks.filter(u => u.subjectId !== subjectId);
  saveState();
  renderAllViews();
  showToast('Materia eliminada');
}

// ====================================================================
// 5. CRONÓMETRO, TEMPORIZADOR POMODORO & ALARMAS
// ====================================================================
let stopwatchTimer = null;
let stopwatchStartTime = 0;
let stopwatchElapsedTime = 0;
let stopwatchIsRunning = false;
let stopwatchLaps = [];

let timerMode = 'stopwatch'; // 'stopwatch', 'countdown' o 'pomodoro'
let pomodoroRemainingSeconds = 25 * 60;
let pomodoroTimer = null;
let pomodoroIsRunning = false;

let countdownTotalSeconds = 5 * 60;
let countdownRemainingSeconds = 5 * 60;
let countdownTimer = null;
let countdownIsRunning = false;

function renderToolsSection() {
  // Renderizar Alarmas
  const alarmsEl = document.getElementById('alarmsList');
  if (alarmsEl) {
    if (state.alarms.length === 0) {
      alarmsEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.88rem; padding: 20px 0; text-align: center;">No hay alarmas configuradas. Agrega una con "+ Nueva Alarma".</div>`;
    } else {
      alarmsEl.innerHTML = state.alarms.map(alarm => {
        const daysShort = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
        const daysDisplay = alarm.days.map(d => daysShort[d]).join(' ');

        return `
          <div class="alarm-card">
            <div>
              <div class="alarm-time">${formatTime12h(alarm.time)}</div>
              <div style="font-weight: 600; font-size: 0.9rem; color: var(--text-secondary); margin-top: 2px;">
                ${escapeHtml(alarm.label || 'Alarma')}
              </div>
              <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
                Repite: ${daysDisplay || 'Una sola vez'}
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 14px;">
              <label class="switch">
                <input type="checkbox" ${alarm.enabled ? 'checked' : ''} onchange="toggleAlarmEnabled('${alarm.id}')">
                <span class="slider"></span>
              </label>
              <button class="btn btn-danger btn-sm btn-icon" onclick="deleteAlarm('${alarm.id}')" title="Eliminar Alarma">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="3 6 5 6 21 6"></polyline>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                </svg>
              </button>
            </div>
          </div>
        `;
      }).join('');
    }
  }
}

function toggleAlarmEnabled(alarmId) {
  const alarm = state.alarms.find(a => a.id === alarmId);
  if (alarm) {
    alarm.enabled = !alarm.enabled;
    saveState();
    showToast(alarm.enabled ? 'Alarma activada' : 'Alarma desactivada');
    renderAllViews();
  }
}

function deleteAlarm(alarmId) {
  state.alarms = state.alarms.filter(a => a.id !== alarmId);
  saveState();
  renderAllViews();
  showToast('Alarma eliminada');
}

// LÓGICA DE CRONÓMETRO, TEMPORIZADOR Y POMODORO (PERSISTENTE EN SEGUNDO PLANO)
function setupStopwatchAndPomodoro() {
  const display = document.getElementById('stopwatchDisplay');
  const btnStart = document.getElementById('btnStopwatchStart');
  const btnLap = document.getElementById('btnStopwatchLap');
  const btnReset = document.getElementById('btnStopwatchReset');
  const lapsContainer = document.getElementById('lapsContainer');
  const lapsList = document.getElementById('lapsList');

  const btnModeStopwatch = document.getElementById('btnModeStopwatch');
  const btnModeCountdown = document.getElementById('btnModeCountdown');
  const btnModeTimer = document.getElementById('btnModeTimer');

  const countdownPanel = document.getElementById('countdownConfigPanel');
  const hrsInput = document.getElementById('countdownHoursInput');
  const minsInput = document.getElementById('countdownMinutesInput');
  const secsInput = document.getElementById('countdownSecondsInput');

  let countdownEndEpoch = 0;
  let pomodoroEndEpoch = 0;
  let timerWorker = null;

  function saveTimerPersistState() {
    try {
      localStorage.setItem(STORAGE_KEYS.TIMER_STATE, JSON.stringify({
        timerMode,
        stopwatchStartEpoch: stopwatchIsRunning ? stopwatchStartTime : 0,
        stopwatchElapsedTime,
        stopwatchIsRunning,
        stopwatchLaps,
        countdownTotalSeconds,
        countdownRemainingSeconds,
        countdownEndEpoch: countdownIsRunning ? countdownEndEpoch : 0,
        countdownIsRunning,
        pomodoroRemainingSeconds,
        pomodoroEndEpoch: pomodoroIsRunning ? pomodoroEndEpoch : 0,
        pomodoroIsRunning
      }));
    } catch (e) {}
  }

  function renderLapsList() {
    if (!lapsContainer || !lapsList) return;
    if (stopwatchLaps.length > 0 && timerMode === 'stopwatch') {
      lapsContainer.style.display = 'block';
      lapsList.innerHTML = stopwatchLaps.map((lap, index) => `
        <div class="lap-row">
          <span>Vuelta ${stopwatchLaps.length - index}</span>
          <span style="font-weight: 700; color: #38bdf8;">${lap}</span>
        </div>
      `).join('');
    } else {
      lapsContainer.style.display = 'none';
      lapsList.innerHTML = '';
    }
  }

  function setActiveModeButton(activeMode) {
    const map = {
      stopwatch: btnModeStopwatch,
      countdown: btnModeCountdown,
      pomodoro: btnModeTimer
    };
    Object.entries(map).forEach(([key, btn]) => {
      if (!btn) return;
      if (key === activeMode) {
        btn.classList.remove('btn-outline');
        btn.classList.add('btn-secondary');
      } else {
        btn.classList.remove('btn-secondary');
        btn.classList.add('btn-outline');
      }
    });
  }

  function readCountdownConfigSeconds() {
    const h = Math.max(0, Math.min(99, parseInt(hrsInput ? hrsInput.value : 0, 10) || 0));
    const m = Math.max(0, Math.min(59, parseInt(minsInput ? minsInput.value : 0, 10) || 0));
    const s = Math.max(0, Math.min(59, parseInt(secsInput ? secsInput.value : 0, 10) || 0));
    return h * 3600 + m * 60 + s;
  }

  function setCountdownInputsDisabled(disabled) {
    [hrsInput, minsInput, secsInput].forEach(inp => {
      if (inp) inp.disabled = disabled;
    });
    document.querySelectorAll('.countdown-preset-btn').forEach(btn => {
      btn.disabled = disabled;
      btn.style.opacity = disabled ? '0.5' : '1';
    });
  }

  function updateStopwatchDisplay() {
    const totalMs = Math.max(0, stopwatchElapsedTime);
    const hours = Math.floor(totalMs / 3600000);
    const minutes = Math.floor((totalMs % 3600000) / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const hundredths = Math.floor((totalMs % 1000) / 10);
    if (hours > 0) {
      display.textContent = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    } else {
      display.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
    }
  }

  function updateCountdownDisplay() {
    const total = Math.max(0, countdownRemainingSeconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      display.textContent = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    } else {
      display.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
  }

  function updatePomodoroDisplay() {
    const minutes = Math.floor(Math.max(0, pomodoroRemainingSeconds) / 60);
    const seconds = Math.max(0, pomodoroRemainingSeconds) % 60;
    display.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  function applyCountdownInputs() {
    if (countdownIsRunning) return;
    countdownTotalSeconds = readCountdownConfigSeconds();
    countdownRemainingSeconds = countdownTotalSeconds;
    if (timerMode === 'countdown') {
      updateCountdownDisplay();
    }
    saveTimerPersistState();
  }

  function startStopwatchLoop() {
    clearInterval(stopwatchTimer);
    stopwatchTimer = setInterval(() => {
      if (!stopwatchIsRunning) return;
      stopwatchElapsedTime = Date.now() - stopwatchStartTime;
      updateStopwatchDisplay();
    }, 50);
  }

  function finishCountdown() {
    clearInterval(countdownTimer);
    countdownIsRunning = false;
    countdownRemainingSeconds = 0;
    countdownEndEpoch = 0;
    updateCountdownDisplay();
    setCountdownInputsDisabled(false);
    btnStart.textContent = 'Iniciar';
    btnStart.classList.replace('btn-danger', 'btn-success');
    saveTimerPersistState();
    triggerLiveAlert({
      title: '¡TEMPORIZADOR FINALIZADO!',
      taskName: 'Cuenta regresiva completada',
      timeText: 'El tiempo configurado ha terminado',
      isAlarm: true
    });
  }

  function startCountdownLoop() {
    clearInterval(countdownTimer);
    countdownTimer = setInterval(() => {
      if (!countdownIsRunning) return;
      const secsLeft = Math.max(0, Math.ceil((countdownEndEpoch - Date.now()) / 1000));
      countdownRemainingSeconds = secsLeft;
      updateCountdownDisplay();
      if (secsLeft <= 0) {
        finishCountdown();
      }
    }, 250);
  }

  function finishPomodoro() {
    clearInterval(pomodoroTimer);
    pomodoroIsRunning = false;
    pomodoroRemainingSeconds = 0;
    pomodoroEndEpoch = 0;
    updatePomodoroDisplay();
    btnStart.textContent = 'Iniciar';
    btnStart.classList.replace('btn-danger', 'btn-success');
    saveTimerPersistState();
    triggerLiveAlert({
      title: '¡SESIÓN POMODORO COMPLETADA!',
      taskName: '25 minutos de concentración cumplidos',
      timeText: 'Toma un descanso merecido de 5 minutos',
      isAlarm: true
    });
  }

  function startPomodoroLoop() {
    clearInterval(pomodoroTimer);
    pomodoroTimer = setInterval(() => {
      if (!pomodoroIsRunning) return;
      const secsLeft = Math.max(0, Math.ceil((pomodoroEndEpoch - Date.now()) / 1000));
      pomodoroRemainingSeconds = secsLeft;
      updatePomodoroDisplay();
      if (secsLeft <= 0) {
        finishPomodoro();
      }
    }, 250);
  }

  function syncTimersFromWallClock() {
    if (stopwatchIsRunning && stopwatchStartTime > 0) {
      stopwatchElapsedTime = Date.now() - stopwatchStartTime;
      if (timerMode === 'stopwatch') updateStopwatchDisplay();
    }
    if (countdownIsRunning && countdownEndEpoch > 0) {
      const secsLeft = Math.max(0, Math.ceil((countdownEndEpoch - Date.now()) / 1000));
      countdownRemainingSeconds = secsLeft;
      if (timerMode === 'countdown') updateCountdownDisplay();
      if (secsLeft <= 0) finishCountdown();
    }
    if (pomodoroIsRunning && pomodoroEndEpoch > 0) {
      const secsLeft = Math.max(0, Math.ceil((pomodoroEndEpoch - Date.now()) / 1000));
      pomodoroRemainingSeconds = secsLeft;
      if (timerMode === 'pomodoro') updatePomodoroDisplay();
      if (secsLeft <= 0) finishPomodoro();
    }
  }

  // Web Worker de respaldo para verificar fin del temporizador en segundo plano
  if (window.Worker && window.Blob) {
    try {
      const wBlob = new Blob(['setInterval(() => postMessage("t"), 1000);'], { type: 'application/javascript' });
      timerWorker = new Worker(URL.createObjectURL(wBlob));
      timerWorker.onmessage = syncTimersFromWallClock;
    } catch (e) {}
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncTimersFromWallClock();
    }
  });

  [hrsInput, minsInput, secsInput].forEach(inp => {
    if (inp) {
      inp.addEventListener('input', applyCountdownInputs);
      inp.addEventListener('change', applyCountdownInputs);
    }
  });

  document.querySelectorAll('.countdown-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (countdownIsRunning) return;
      const total = parseInt(btn.dataset.presetSec, 10) || 300;
      const hrs = Math.floor(total / 3600);
      const mins = Math.floor((total % 3600) / 60);
      const secs = total % 60;
      if (hrsInput) hrsInput.value = hrs;
      if (minsInput) minsInput.value = mins;
      if (secsInput) secsInput.value = secs;
      applyCountdownInputs();
    });
  });

  if (btnModeStopwatch) {
    btnModeStopwatch.addEventListener('click', () => {
      timerMode = 'stopwatch';
      setActiveModeButton('stopwatch');
      resetAllStopwatchState();
      display.textContent = '00:00.00';
      if (countdownPanel) countdownPanel.style.display = 'none';
      btnLap.style.display = 'inline-flex';
      renderLapsList();
      saveTimerPersistState();
    });
  }

  if (btnModeCountdown) {
    btnModeCountdown.addEventListener('click', () => {
      timerMode = 'countdown';
      setActiveModeButton('countdown');
      resetAllStopwatchState();
      if (countdownPanel) countdownPanel.style.display = 'block';
      applyCountdownInputs();
      btnLap.style.display = 'none';
      renderLapsList();
      saveTimerPersistState();
    });
  }

  if (btnModeTimer) {
    btnModeTimer.addEventListener('click', () => {
      timerMode = 'pomodoro';
      setActiveModeButton('pomodoro');
      resetAllStopwatchState();
      pomodoroRemainingSeconds = 25 * 60;
      if (countdownPanel) countdownPanel.style.display = 'none';
      updatePomodoroDisplay();
      btnLap.style.display = 'none';
      renderLapsList();
      saveTimerPersistState();
    });
  }

  function resetAllStopwatchState() {
    clearInterval(stopwatchTimer);
    clearInterval(pomodoroTimer);
    clearInterval(countdownTimer);
    stopwatchIsRunning = false;
    pomodoroIsRunning = false;
    countdownIsRunning = false;
    stopwatchElapsedTime = 0;
    stopwatchStartTime = 0;
    countdownEndEpoch = 0;
    pomodoroEndEpoch = 0;
    stopwatchLaps = [];
    setCountdownInputsDisabled(false);
    btnStart.textContent = 'Iniciar';
    btnStart.classList.replace('btn-danger', 'btn-success');
    btnLap.disabled = true;
  }

  btnStart.addEventListener('click', () => {
    getAudioContext();
    if (timerMode === 'stopwatch') {
      if (!stopwatchIsRunning) {
        stopwatchIsRunning = true;
        stopwatchStartTime = Date.now() - stopwatchElapsedTime;
        startStopwatchLoop();
        btnStart.textContent = 'Pausar';
        btnStart.classList.replace('btn-success', 'btn-danger');
        btnLap.disabled = false;
      } else {
        stopwatchElapsedTime = Date.now() - stopwatchStartTime;
        stopwatchIsRunning = false;
        clearInterval(stopwatchTimer);
        updateStopwatchDisplay();
        btnStart.textContent = 'Reanudar';
        btnStart.classList.replace('btn-danger', 'btn-success');
        btnLap.disabled = true;
      }
      saveTimerPersistState();
    } else if (timerMode === 'countdown') {
      if (!countdownIsRunning) {
        if (countdownRemainingSeconds <= 0) {
          applyCountdownInputs();
        }
        if (countdownRemainingSeconds <= 0) {
          showToast('Elige al menos 1 segundo para el temporizador.', 'warning');
          return;
        }
        countdownIsRunning = true;
        setCountdownInputsDisabled(true);
        countdownEndEpoch = Date.now() + countdownRemainingSeconds * 1000;
        btnStart.textContent = 'Pausar';
        btnStart.classList.replace('btn-success', 'btn-danger');
        startCountdownLoop();
      } else {
        countdownRemainingSeconds = Math.max(0, Math.ceil((countdownEndEpoch - Date.now()) / 1000));
        countdownIsRunning = false;
        countdownEndEpoch = 0;
        clearInterval(countdownTimer);
        setCountdownInputsDisabled(false);
        updateCountdownDisplay();
        btnStart.textContent = 'Reanudar';
        btnStart.classList.replace('btn-danger', 'btn-success');
      }
      saveTimerPersistState();
    } else {
      if (!pomodoroIsRunning) {
        if (pomodoroRemainingSeconds <= 0) pomodoroRemainingSeconds = 25 * 60;
        pomodoroIsRunning = true;
        pomodoroEndEpoch = Date.now() + pomodoroRemainingSeconds * 1000;
        btnStart.textContent = 'Pausar';
        btnStart.classList.replace('btn-success', 'btn-danger');
        startPomodoroLoop();
      } else {
        pomodoroRemainingSeconds = Math.max(0, Math.ceil((pomodoroEndEpoch - Date.now()) / 1000));
        pomodoroIsRunning = false;
        pomodoroEndEpoch = 0;
        clearInterval(pomodoroTimer);
        updatePomodoroDisplay();
        btnStart.textContent = 'Reanudar';
        btnStart.classList.replace('btn-danger', 'btn-success');
      }
      saveTimerPersistState();
    }
  });

  btnLap.addEventListener('click', () => {
    if (timerMode === 'stopwatch' && stopwatchIsRunning) {
      stopwatchLaps.unshift(display.textContent);
      renderLapsList();
      saveTimerPersistState();
    }
  });

  btnReset.addEventListener('click', () => {
    resetAllStopwatchState();
    if (timerMode === 'stopwatch') {
      display.textContent = '00:00.00';
      renderLapsList();
    } else if (timerMode === 'countdown') {
      applyCountdownInputs();
    } else {
      pomodoroRemainingSeconds = 25 * 60;
      updatePomodoroDisplay();
    }
    saveTimerPersistState();
  });

  // Restaurar estado persistido al abrir / volver de segundo plano
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.TIMER_STATE) || 'null');
    if (saved) {
      timerMode = saved.timerMode || 'stopwatch';
      stopwatchElapsedTime = saved.stopwatchElapsedTime || 0;
      stopwatchStartTime = saved.stopwatchStartEpoch || 0;
      stopwatchIsRunning = !!saved.stopwatchIsRunning;
      stopwatchLaps = Array.isArray(saved.stopwatchLaps) ? saved.stopwatchLaps : [];
      countdownTotalSeconds = saved.countdownTotalSeconds || 300;
      countdownRemainingSeconds = saved.countdownRemainingSeconds ?? 300;
      countdownEndEpoch = saved.countdownEndEpoch || 0;
      countdownIsRunning = !!saved.countdownIsRunning;
      pomodoroRemainingSeconds = saved.pomodoroRemainingSeconds ?? (25 * 60);
      pomodoroEndEpoch = saved.pomodoroEndEpoch || 0;
      pomodoroIsRunning = !!saved.pomodoroIsRunning;

      if (hrsInput && minsInput && secsInput) {
        hrsInput.value = Math.floor(countdownTotalSeconds / 3600);
        minsInput.value = Math.floor((countdownTotalSeconds % 3600) / 60);
        secsInput.value = countdownTotalSeconds % 60;
      }

      setActiveModeButton(timerMode);
      if (timerMode === 'stopwatch') {
        if (countdownPanel) countdownPanel.style.display = 'none';
        btnLap.style.display = 'inline-flex';
        if (stopwatchIsRunning && stopwatchStartTime > 0) {
          stopwatchElapsedTime = Date.now() - stopwatchStartTime;
          startStopwatchLoop();
          btnStart.textContent = 'Pausar';
          btnStart.classList.replace('btn-success', 'btn-danger');
          btnLap.disabled = false;
        } else if (stopwatchElapsedTime > 0) {
          btnStart.textContent = 'Reanudar';
        }
        updateStopwatchDisplay();
        renderLapsList();
      } else if (timerMode === 'countdown') {
        if (countdownPanel) countdownPanel.style.display = 'block';
        btnLap.style.display = 'none';
        if (countdownIsRunning && countdownEndEpoch > 0) {
          setCountdownInputsDisabled(true);
          btnStart.textContent = 'Pausar';
          btnStart.classList.replace('btn-success', 'btn-danger');
          syncTimersFromWallClock();
          if (countdownIsRunning) startCountdownLoop();
        } else {
          updateCountdownDisplay();
          if (countdownRemainingSeconds > 0 && countdownRemainingSeconds < countdownTotalSeconds) {
            btnStart.textContent = 'Reanudar';
          }
        }
      } else {
        if (countdownPanel) countdownPanel.style.display = 'none';
        btnLap.style.display = 'none';
        if (pomodoroIsRunning && pomodoroEndEpoch > 0) {
          btnStart.textContent = 'Pausar';
          btnStart.classList.replace('btn-success', 'btn-danger');
          syncTimersFromWallClock();
          if (pomodoroIsRunning) startPomodoroLoop();
        } else {
          updatePomodoroDisplay();
          if (pomodoroRemainingSeconds > 0 && pomodoroRemainingSeconds < 25 * 60) {
            btnStart.textContent = 'Reanudar';
          }
        }
      }
    }
  } catch (e) {}
}

// ====================================================================
// NAVEGACIÓN ENTRE SECCIONES
// ====================================================================
function navigateToTab(tabId) {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.tab === tabId);
  });

  document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });

  document.querySelectorAll('.mobile-dropdown-link').forEach(link => {
    link.classList.toggle('active', link.dataset.tab === tabId);
  });

  document.querySelectorAll('.tab-section').forEach(sec => {
    sec.classList.remove('active');
  });

  const targetSection = document.getElementById(`tab-${tabId}`);
  if (targetSection) targetSection.classList.add('active');

  const titleMap = {
    dashboard: 'Resumen General ("Todo en Uno")',
    daily: 'Tareas Diarias & Rutina con Horario',
    calendar: 'Calendario (Diario, Semanal, Mensual)',
    study: 'Estudios & Universidad (Horarios y Asignaturas)',
    tools: 'Alarmas Inteligentes & Cronómetro'
  };

  const pageTitle = document.getElementById('pageTitle');
  if (pageTitle && titleMap[tabId]) {
    pageTitle.textContent = titleMap[tabId];
  }
}

// ====================================================================
// MODALES & FORMULARIOS
// ====================================================================
function setupModals() {
  // Abrir y cerrar con data attributes
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => {
      const modalId = btn.dataset.closeModal;
      const modal = document.getElementById(modalId);
      if (modal) modal.classList.remove('show');
    });
  });

  // Cerrar al hacer clic en el backdrop
  document.querySelectorAll('.modal-backdrop').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.remove('show');
    });
  });

  // Botones de apertura
  const btnQuickAdd = document.getElementById('btnQuickAddTask');
  const btnOpenDaily = document.getElementById('btnOpenDailyTaskModal');
  const btnCalAddDay = document.getElementById('btnCalAddDayTask');

  const openDailyModal = () => {
    const modal = document.getElementById('modalDailyTask');
    const dateInput = document.getElementById('taskDateInput');
    if (dateInput) dateInput.value = selectedDailyDate;
    if (modal) modal.classList.add('show');
  };

  if (btnQuickAdd) btnQuickAdd.addEventListener('click', openDailyModal);
  if (btnOpenDaily) btnOpenDaily.addEventListener('click', openDailyModal);
  if (btnCalAddDay) btnCalAddDay.addEventListener('click', () => {
    const modal = document.getElementById('modalDailyTask');
    const dateInput = document.getElementById('taskDateInput');
    if (dateInput) dateInput.value = selectedCalendarDay;
    if (modal) modal.classList.add('show');
  });

  // Formulario Tarea Diaria
  const formDailyTask = document.getElementById('formDailyTask');
  if (formDailyTask) {
    formDailyTask.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = document.getElementById('taskTitleInput').value.trim();
      const startTime = document.getElementById('taskStartTimeInput').value;
      const endTime = document.getElementById('taskEndTimeInput').value || startTime;
      const date = document.getElementById('taskDateInput').value || getTodayISOString();
      const category = document.getElementById('taskCategoryInput').value;
      const notify = document.getElementById('taskNotifyCheckbox').checked;
      const repeatDaily = document.getElementById('taskRepeatDailyCheckbox').checked;

      if (!title || !startTime) return;

      const newTask = {
        id: 't_' + Date.now(),
        title,
        startTime,
        endTime,
        date,
        category,
        notify,
        repeatDaily,
        completed: false
      };

      state.dailyTasks.push(newTask);
      saveState();
      renderAllViews();
      showToast(`Tarea "${title}" programada a las ${formatTime12h(startTime)}`);
      document.getElementById('modalDailyTask').classList.remove('show');
      formDailyTask.reset();
    });
  }

  // Modales Metas (Diaria, Semanal o Mensual con Días, Calendario Multi-Fecha y Cálculo Automático)
  const btnOpenWeekly = document.getElementById('btnOpenWeeklyModal');
  const btnOpenMonthly = document.getElementById('btnOpenMonthlyModal');
  const modalGoal = document.getElementById('modalGoal');
  const modalGoalTitle = document.getElementById('modalGoalTitle');
  const goalTypeInput = document.getElementById('goalTypeInput');
  const goalDateGroup = document.getElementById('goalDateGroup');
  const goalDateInput = document.getElementById('goalDateInput');
  const goalTimeInput = document.getElementById('goalTimeInput');
  const goalWeekdaysGroup = document.getElementById('goalWeekdaysGroup');
  const goalMultiDateGroup = document.getElementById('goalMultiDateGroup');
  const btnGoalAllDays = document.getElementById('btnGoalAllDays');
  const btnToggleGoalCalendar = document.getElementById('btnToggleGoalCalendar');
  const goalMultiCalendarBox = document.getElementById('goalMultiCalendarBox');
  const goalMiniCalGrid = document.getElementById('goalMiniCalGrid');
  const goalCalMonthLabel = document.getElementById('goalCalMonthLabel');
  const goalCalPrevMonth = document.getElementById('goalCalPrevMonth');
  const goalCalNextMonth = document.getElementById('goalCalNextMonth');
  const goalSelectedDatesChips = document.getElementById('goalSelectedDatesChips');
  const btnGoalAutoCalc = document.getElementById('btnGoalAutoCalc');
  const goalAutoCalcStatus = document.getElementById('goalAutoCalcStatus');

  let goalSelectedDates = [];
  let goalMiniCalDate = new Date();

  function renderGoalSelectedDatesChips() {
    if (!goalSelectedDatesChips) return;
    goalSelectedDates.sort();
    if (goalSelectedDates.length === 0) {
      goalSelectedDatesChips.innerHTML = '';
      return;
    }
    goalSelectedDatesChips.innerHTML = goalSelectedDates.map(dStr => `
      <span class="goal-date-chip">
        ${dStr}
        <button type="button" data-remove-goal-date="${dStr}" title="Quitar fecha">&times;</button>
      </span>
    `).join('');

    goalSelectedDatesChips.querySelectorAll('[data-remove-goal-date]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.removeGoalDate;
        goalSelectedDates = goalSelectedDates.filter(x => x !== target);
        renderGoalMiniCalendar();
        renderGoalSelectedDatesChips();
      });
    });
  }

  function renderGoalMiniCalendar() {
    if (!goalMiniCalGrid || !goalCalMonthLabel) return;
    const year = goalMiniCalDate.getFullYear();
    const month = goalMiniCalDate.getMonth();
    goalCalMonthLabel.textContent = `${MONTHS_NAMES[month]} ${year}`;

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const totalDays = lastDay.getDate();
    let startingDay = firstDay.getDay() - 1;
    if (startingDay < 0) startingDay = 6;
    const todayISO = getTodayISOString();

    let html = '';
    for (let i = 0; i < startingDay; i++) {
      html += `<div class="goal-mini-cal-cell empty"></div>`;
    }
    for (let d = 1; d <= totalDays; d++) {
      const dStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isSelected = goalSelectedDates.includes(dStr);
      const isToday = dStr === todayISO;
      html += `<button type="button" class="goal-mini-cal-cell ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}" data-goal-cal-date="${dStr}">${d}</button>`;
    }
    goalMiniCalGrid.innerHTML = html;

    goalMiniCalGrid.querySelectorAll('[data-goal-cal-date]').forEach(cell => {
      cell.addEventListener('click', () => {
        const dStr = cell.dataset.goalCalDate;
        if (goalSelectedDates.includes(dStr)) {
          goalSelectedDates = goalSelectedDates.filter(x => x !== dStr);
        } else {
          goalSelectedDates.push(dStr);
          if (goalDateInput && !goalDateInput.value) goalDateInput.value = dStr;
        }
        renderGoalMiniCalendar();
        renderGoalSelectedDatesChips();
      });
    });
  }

  if (goalCalPrevMonth) {
    goalCalPrevMonth.addEventListener('click', () => {
      goalMiniCalDate.setMonth(goalMiniCalDate.getMonth() - 1);
      renderGoalMiniCalendar();
    });
  }
  if (goalCalNextMonth) {
    goalCalNextMonth.addEventListener('click', () => {
      goalMiniCalDate.setMonth(goalMiniCalDate.getMonth() + 1);
      renderGoalMiniCalendar();
    });
  }

  if (btnToggleGoalCalendar && goalMultiCalendarBox) {
    btnToggleGoalCalendar.addEventListener('click', () => {
      const showing = goalMultiCalendarBox.style.display !== 'none';
      goalMultiCalendarBox.style.display = showing ? 'none' : 'block';
      if (!showing) renderGoalMiniCalendar();
    });
  }

  if (btnGoalAllDays) {
    btnGoalAllDays.addEventListener('click', () => {
      const boxes = Array.from(document.querySelectorAll('input[name="goalWeekday"]'));
      const allChecked = boxes.every(b => b.checked);
      boxes.forEach(b => { b.checked = !allChecked; });
      btnGoalAllDays.classList.toggle('active', !allChecked);
    });
  }

  document.querySelectorAll('input[name="goalWeekday"]').forEach(cb => {
    cb.addEventListener('change', () => {
      if (!btnGoalAllDays) return;
      const boxes = Array.from(document.querySelectorAll('input[name="goalWeekday"]'));
      btnGoalAllDays.classList.toggle('active', boxes.every(b => b.checked));
    });
  });

  if (btnGoalAutoCalc) {
    btnGoalAutoCalc.addEventListener('click', () => {
      const type = goalTypeInput ? goalTypeInput.value : 'weekly';
      if (type === 'daily') return;

      const anchorISO = (goalSelectedDates.length > 0 ? goalSelectedDates[0] : null)
        || (goalDateInput && goalDateInput.value)
        || selectedCalendarDay
        || getTodayISOString();

      const [ay, am, ad] = anchorISO.split('-').map(Number);
      const startObj = new Date(ay, am - 1, ad);
      const endObj = new Date(ay, am - 1, ad);

      if (type === 'weekly') {
        endObj.setDate(endObj.getDate() + 6); // 7 días exactos (1 semana)
      } else {
        endObj.setMonth(endObj.getMonth() + 1); // 1 mes completo
      }

      const endISO = `${endObj.getFullYear()}-${String(endObj.getMonth() + 1).padStart(2, '0')}-${String(endObj.getDate()).padStart(2, '0')}`;
      if (goalDateInput) goalDateInput.value = endISO;

      const checkedWeekdays = Array.from(document.querySelectorAll('input[name="goalWeekday"]:checked'))
        .map(cb => parseInt(cb.value, 10));

      const computedDates = [];
      const cursor = new Date(startObj);
      while (cursor <= endObj) {
        if (checkedWeekdays.length === 0 || checkedWeekdays.includes(cursor.getDay())) {
          const cISO = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
          computedDates.push(cISO);
        }
        cursor.setDate(cursor.getDate() + 1);
      }

      goalSelectedDates = computedDates;
      if (goalMultiCalendarBox) goalMultiCalendarBox.style.display = 'block';
      goalMiniCalDate = new Date(startObj);
      renderGoalMiniCalendar();
      renderGoalSelectedDatesChips();

      if (goalAutoCalcStatus) {
        goalAutoCalcStatus.style.display = 'block';
        const periodLabel = type === 'weekly' ? '1 semana' : '1 mes';
        goalAutoCalcStatus.textContent = `✅ Calculado (${periodLabel}): del ${anchorISO} al ${endISO} (${computedDates.length} día(s))`;
      }
    });
  }

  function updateGoalModalFieldsByType() {
    if (!goalTypeInput) return;
    const type = goalTypeInput.value;
    if (type === 'daily') {
      if (goalDateGroup) goalDateGroup.style.display = 'none';
      if (goalWeekdaysGroup) goalWeekdaysGroup.style.display = 'none';
      if (goalMultiDateGroup) goalMultiDateGroup.style.display = 'none';
      if (modalGoalTitle) modalGoalTitle.textContent = 'Nueva Tarea / Meta Diaria';
    } else {
      if (goalDateGroup) goalDateGroup.style.display = 'flex';
      if (goalWeekdaysGroup) goalWeekdaysGroup.style.display = 'flex';
      if (goalMultiDateGroup) goalMultiDateGroup.style.display = 'flex';
      if (modalGoalTitle) {
        modalGoalTitle.textContent = type === 'weekly'
          ? 'Nueva Tarea / Meta Semanal'
          : 'Nueva Tarea / Meta Mensual';
      }
    }
  }

  if (goalTypeInput) {
    goalTypeInput.addEventListener('change', updateGoalModalFieldsByType);
  }

  const openGoalModalWithDefault = (defaultType) => {
    goalSelectedDates = [];
    goalMiniCalDate = new Date();
    document.querySelectorAll('input[name="goalWeekday"]').forEach(cb => { cb.checked = false; });
    if (btnGoalAllDays) btnGoalAllDays.classList.remove('active');
    if (goalMultiCalendarBox) goalMultiCalendarBox.style.display = 'none';
    if (goalAutoCalcStatus) goalAutoCalcStatus.style.display = 'none';
    renderGoalSelectedDatesChips();

    if (goalTypeInput) goalTypeInput.value = defaultType;
    if (goalDateInput) goalDateInput.value = selectedCalendarDay || getTodayISOString();
    if (goalTimeInput && !goalTimeInput.value) goalTimeInput.value = '08:00';
    updateGoalModalFieldsByType();
    if (modalGoal) modalGoal.classList.add('show');
  };

  if (btnOpenWeekly) {
    btnOpenWeekly.addEventListener('click', () => openGoalModalWithDefault('weekly'));
  }

  if (btnOpenMonthly) {
    btnOpenMonthly.addEventListener('click', () => openGoalModalWithDefault('monthly'));
  }

  const formGoal = document.getElementById('formGoal');
  if (formGoal) {
    formGoal.addEventListener('submit', (e) => {
      e.preventDefault();
      const type = goalTypeInput ? goalTypeInput.value : 'weekly';
      const title = document.getElementById('goalTitleInput').value.trim();
      const dueDate = goalDateInput ? goalDateInput.value : '';
      const dueTime = goalTimeInput ? (goalTimeInput.value || '08:00') : '08:00';
      const priority = document.getElementById('goalPriorityInput').value;

      if (!title) return;

      if (type === 'daily') {
        state.dailyTasks.push({
          id: 'd_' + Date.now(),
          title,
          startTime: dueTime,
          endTime: dueTime,
          date: getTodayISOString(),
          repeatDaily: true,
          category: 'rutina',
          priority,
          notify: true,
          completed: false
        });
        showToast('Meta diaria agregada a tu rutina');
      } else {
        const weekdays = Array.from(document.querySelectorAll('input[name="goalWeekday"]:checked'))
          .map(cb => parseInt(cb.value, 10));
        const newGoal = {
          id: 'g_' + Date.now(),
          title,
          startDate: getTodayISOString(),
          dueDate: dueDate || (goalSelectedDates.length > 0 ? goalSelectedDates[goalSelectedDates.length - 1] : ''),
          dueTime,
          weekdays,
          selectedDates: [...goalSelectedDates],
          priority,
          completed: false
        };
        if (type === 'weekly') {
          state.weeklyGoals.push(newGoal);
        } else {
          state.monthlyGoals.push(newGoal);
        }
        showToast('Meta programada correctamente');
      }

      saveState();
      renderAllViews();
      modalGoal.classList.remove('show');
      formGoal.reset();
    });
  }

  // Modal Eventos y Cumpleaños del Calendario
  const btnCalAddEvent = document.getElementById('btnCalAddEvent');
  const modalCalEvent = document.getElementById('modalCalendarEvent');
  const formCalEvent = document.getElementById('formCalendarEvent');
  const eventTypeInput = document.getElementById('eventTypeInput');
  const eventRepeatYearlyInput = document.getElementById('eventRepeatYearlyInput');

  window.openCalendarEventModal = (dateStr) => {
    const evDateInp = document.getElementById('eventDateInput');
    if (evDateInp) evDateInp.value = dateStr || selectedCalendarDay || getTodayISOString();
    if (modalCalEvent) modalCalEvent.classList.add('show');
  };

  if (btnCalAddEvent) {
    btnCalAddEvent.addEventListener('click', () => window.openCalendarEventModal(selectedCalendarDay));
  }

  if (eventTypeInput && eventRepeatYearlyInput) {
    eventTypeInput.addEventListener('change', () => {
      eventRepeatYearlyInput.checked = (eventTypeInput.value === 'birthday');
    });
  }

  if (formCalEvent) {
    formCalEvent.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = document.getElementById('eventTitleInput').value.trim();
      const type = eventTypeInput ? eventTypeInput.value : 'event';
      const date = document.getElementById('eventDateInput').value;
      const time = document.getElementById('eventTimeInput').value || '09:00';
      const repeatYearly = eventRepeatYearlyInput ? eventRepeatYearlyInput.checked : false;
      const notes = document.getElementById('eventNotesInput').value.trim();

      if (!title || !date) return;

      state.calendarEvents.push({
        id: 'ev_' + Date.now(),
        title,
        type,
        date,
        time,
        repeatYearly,
        notes
      });

      saveState();
      renderAllViews();
      showToast(type === 'birthday' ? '🎂 Cumpleaños guardado en tu calendario' : '🎉 Evento guardado en tu calendario');
      if (modalCalEvent) modalCalEvent.classList.remove('show');
      formCalEvent.reset();
    });
  }

  // Modales Universidad: Tareas / Exámenes
  const btnOpenUni1 = document.getElementById('btnOpenUniTaskModal');
  const btnOpenUni2 = document.getElementById('btnOpenUniTaskModal2');
  const modalUniTask = document.getElementById('modalUniTask');

  const openUniModal = () => {
    if (state.subjects.length === 0) {
      showToast('Crea al menos una materia antes de registrar trabajos', 'warning');
      document.getElementById('modalSubject').classList.add('show');
      return;
    }
    updateSubjectSelectOptions();
    document.getElementById('uniTaskDueDateInput').value = getTodayISOString();
    modalUniTask.classList.add('show');
  };

  if (btnOpenUni1) btnOpenUni1.addEventListener('click', openUniModal);
  if (btnOpenUni2) btnOpenUni2.addEventListener('click', openUniModal);

  const formUniTask = document.getElementById('formUniTask');
  if (formUniTask) {
    formUniTask.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = document.getElementById('uniTaskTitleInput').value.trim();
      const subjectId = document.getElementById('uniTaskSubjectSelect').value;
      const type = document.getElementById('uniTaskTypeInput').value;
      const dueDate = document.getElementById('uniTaskDueDateInput').value;
      const dueTime = document.getElementById('uniTaskDueTimeInput').value || '23:59';

      if (!title || !subjectId) return;

      state.uniTasks.push({
        id: 'ut_' + Date.now(),
        title,
        subjectId,
        type,
        dueDate,
        dueTime,
        status: 'pendiente'
      });

      saveState();
      renderAllViews();
      showToast('Trabajo universitario guardado');
      modalUniTask.classList.remove('show');
      formUniTask.reset();
    });
  }

  // Modales Materias
  const btnOpenSub1 = document.getElementById('btnOpenSubjectModal');
  const btnOpenSub2 = document.getElementById('btnOpenSubjectModal2');
  const modalSubject = document.getElementById('modalSubject');

  if (btnOpenSub1) btnOpenSub1.addEventListener('click', () => modalSubject.classList.add('show'));
  if (btnOpenSub2) btnOpenSub2.addEventListener('click', () => modalSubject.classList.add('show'));

  const formSubject = document.getElementById('formSubject');
  if (formSubject) {
    formSubject.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('subjectNameInput').value.trim();
      const prof = document.getElementById('subjectProfInput').value.trim();
      const color = document.getElementById('subjectColorInput').value;

      if (!name) return;

      state.subjects.push({
        id: 'sub_' + Date.now(),
        name,
        prof,
        color
      });

      saveState();
      renderAllViews();
      showToast(`Materia "${name}" agregada`);
      modalSubject.classList.remove('show');
      formSubject.reset();
    });
  }

  // Modales Bloques de Estudio Semanal
  const btnOpenBlock = document.getElementById('btnOpenStudyBlockModal');
  const modalBlock = document.getElementById('modalStudyBlock');

  if (btnOpenBlock) {
    btnOpenBlock.addEventListener('click', () => {
      if (state.subjects.length === 0) {
        showToast('Primero crea al menos una materia', 'warning');
        modalSubject.classList.add('show');
        return;
      }
      updateSubjectSelectOptions();
      modalBlock.classList.add('show');
    });
  }

  const formStudyBlock = document.getElementById('formStudyBlock');
  if (formStudyBlock) {
    formStudyBlock.addEventListener('submit', (e) => {
      e.preventDefault();
      const subjectId = document.getElementById('blockSubjectSelect').value;
      const dayOfWeek = parseInt(document.getElementById('blockDaySelect').value, 10);
      const startTime = document.getElementById('blockStartTimeInput').value;
      const endTime = document.getElementById('blockEndTimeInput').value;
      const notes = document.getElementById('blockNotesInput').value.trim();

      if (!subjectId || !startTime || !endTime) return;

      state.studyBlocks.push({
        id: 'sb_' + Date.now(),
        subjectId,
        dayOfWeek,
        startTime,
        endTime,
        notes
      });

      saveState();
      renderAllViews();
      showToast('Bloque de estudio semanal guardado');
      modalBlock.classList.remove('show');
      formStudyBlock.reset();
    });
  }

  // Modales Alarmas
  const btnOpenAlarm = document.getElementById('btnOpenAlarmModal');
  const modalAlarm = document.getElementById('modalAlarm');

  if (btnOpenAlarm) btnOpenAlarm.addEventListener('click', () => modalAlarm.classList.add('show'));

  const formAlarm = document.getElementById('formAlarm');
  if (formAlarm) {
    formAlarm.addEventListener('submit', (e) => {
      e.preventDefault();
      const time = document.getElementById('alarmTimeInput').value;
      const label = document.getElementById('alarmLabelInput').value.trim() || 'Alarma';
      const dayCheckboxes = document.querySelectorAll('input[name="alarmDay"]:checked');
      const days = Array.from(dayCheckboxes).map(cb => parseInt(cb.value, 10));

      if (!time) return;

      state.alarms.push({
        id: 'al_' + Date.now(),
        time,
        label,
        days: days.length > 0 ? days : [0,1,2,3,4,5,6],
        enabled: true
      });

      saveState();
      renderAllViews();
      showToast(`Alarma fijada para las ${formatTime12h(time)}`);
      modalAlarm.classList.remove('show');
      formAlarm.reset();
    });
  }

  // Controles de la advertencia emergente en tiempo real
  const btnAlertComplete = document.getElementById('btnAlertComplete');
  const btnAlertSnooze = document.getElementById('btnAlertSnooze');
  const btnAlertDismiss = document.getElementById('btnAlertDismiss');

  if (btnAlertComplete) btnAlertComplete.addEventListener('click', completeActiveAlertTask);
  if (btnAlertSnooze) btnAlertSnooze.addEventListener('click', snoozeLiveAlert);
  if (btnAlertDismiss) btnAlertDismiss.addEventListener('click', dismissLiveAlert);
}

// ====================================================================
// EXPORTAR Y RESPALDO
// ====================================================================
function setupBackupAndExport() {
  const btnExport = document.getElementById('btnExportData');
  if (btnExport) {
    btnExport.addEventListener('click', () => {
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `Brizo_Respaldo_${getTodayISOString()}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      showToast('Respaldo JSON descargado correctamente');
    });
  }
}

// ====================================================================
// ESCAPAR HTML PARA SEGURIDAD
// ====================================================================
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ====================================================================
// INICIALIZACIÓN GENERAL
// ====================================================================
document.addEventListener('DOMContentLoaded', () => {
  loadState();

  // Tema inicial
  if (state.settings.theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    const label = document.getElementById('themeLabel');
    if (label) label.textContent = 'Modo Claro';
    const dLabel = document.getElementById('drawerThemeLabel');
    if (dLabel) dLabel.textContent = 'Claro';
  } else {
    document.documentElement.setAttribute('data-theme', 'light');
    const label = document.getElementById('themeLabel');
    if (label) label.textContent = 'Modo Oscuro';
    const dLabel = document.getElementById('drawerThemeLabel');
    if (dLabel) dLabel.textContent = 'Oscuro';
  }

  // Toggle de Tema
  const themeBtn = document.getElementById('themeToggleBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      state.settings.theme = next;
      saveState();
      const label = document.getElementById('themeLabel');
      if (label) label.textContent = next === 'light' ? 'Modo Oscuro' : 'Modo Claro';
      const drawerLabel = document.getElementById('drawerThemeLabel');
      if (drawerLabel) drawerLabel.textContent = next === 'light' ? 'Oscuro' : 'Claro';
    });
  }

  // Navegación Sidebar & Móvil
  document.querySelectorAll('.nav-item, .mobile-nav-btn').forEach(item => {
    item.addEventListener('click', () => {
      navigateToTab(item.dataset.tab);
    });
  });

  // Selector de días en Horario de Estudio
  document.querySelectorAll('.study-day-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.study-day-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      selectedStudyDayFilter = pill.dataset.day;
      renderStudySection();
    });
  });

  // Selector de fecha en tareas diarias
  const dailyDatePicker = document.getElementById('dailyDatePicker');
  if (dailyDatePicker) {
    dailyDatePicker.value = selectedDailyDate;
    dailyDatePicker.addEventListener('change', (e) => {
      selectedDailyDate = e.target.value;
      renderDailyTimeline();
    });
  }

  // Filtros de tareas diarias
  const btnFAll = document.getElementById('btnFilterAllDaily');
  const btnFPending = document.getElementById('btnFilterPendingDaily');
  const btnFDone = document.getElementById('btnFilterDoneDaily');

  if (btnFAll && btnFPending && btnFDone) {
    btnFAll.addEventListener('click', () => {
      dailyFilterMode = 'all';
      btnFAll.classList.replace('btn-outline', 'btn-secondary');
      btnFPending.classList.replace('btn-secondary', 'btn-outline');
      btnFDone.classList.replace('btn-secondary', 'btn-outline');
      renderDailyTimeline();
    });
    btnFPending.addEventListener('click', () => {
      dailyFilterMode = 'pending';
      btnFPending.classList.replace('btn-outline', 'btn-secondary');
      btnFAll.classList.replace('btn-secondary', 'btn-outline');
      btnFDone.classList.replace('btn-secondary', 'btn-outline');
      renderDailyTimeline();
    });
    btnFDone.addEventListener('click', () => {
      dailyFilterMode = 'done';
      btnFDone.classList.replace('btn-outline', 'btn-secondary');
      btnFAll.classList.replace('btn-secondary', 'btn-outline');
      btnFPending.classList.replace('btn-secondary', 'btn-outline');
      renderDailyTimeline();
    });
  }

  // Navegación de meses en calendario
  const calPrev = document.getElementById('calPrevMonth');
  const calNext = document.getElementById('calNextMonth');

  if (calPrev) {
    calPrev.addEventListener('click', () => {
      currentCalendarDate.setMonth(currentCalendarDate.getMonth() - 1);
      renderCalendar();
    });
  }

  if (calNext) {
    calNext.addEventListener('click', () => {
      currentCalendarDate.setMonth(currentCalendarDate.getMonth() + 1);
      renderCalendar();
    });
  }

  // Probar alerta con botón lateral
  const btnSoundTest = document.getElementById('btnSoundTest');
  if (btnSoundTest) {
    btnSoundTest.addEventListener('click', () => {
      triggerLiveAlert({
        title: '¡PRUEBA DE ADVERTENCIA!',
        taskName: 'Poner la cama',
        timeText: 'Horario: 6:00 a.m. - 6:05 a.m.',
        isAlarm: false
      });
    });
  }

  // Setup de módulos
  setupPinLock();
  setupModals();
  setupMobileFeatures();
  setupStopwatchAndPomodoro();
  setupBackupAndExport();
  initDesktopNotifications();

  // Render inicial
  renderAllViews();

  // Iniciar reloj y detector en tiempo real
  startLiveEngine();
});

let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

// Configuración de funciones para el Celular, Menú Desplegable y Descarga APK
function setupMobileFeatures() {
  const btnOpenMobile = document.getElementById('btnOpenMobileModal');
  const btnSidebarMobile = document.getElementById('btnSidebarMobile');
  const modalMobile = document.getElementById('modalMobileConnect');
  const networkUrlBox = document.getElementById('mobileNetworkUrl');
  const btnCopy = document.getElementById('btnCopyNetworkUrl');

  const btnMobileNavToggle = document.getElementById('btnMobileNavToggle');
  const btnCloseMobileNav = document.getElementById('btnCloseMobileNav');
  const mobileDropdownNav = document.getElementById('mobileDropdownNav');
  const mobileDrawerBackdrop = document.getElementById('mobileDrawerBackdrop');
  const btnDownloadApk = document.getElementById('btnDownloadApk');
  const modalDownloadApk = document.getElementById('modalDownloadApk');
  const btnPwaInstallPrompt = document.getElementById('btnPwaInstallPrompt');
  const btnCopyGithubQrUrl = document.getElementById('btnCopyGithubQrUrl');
  const githubAppUrlBox = document.getElementById('githubAppUrlBox');
  const btnDrawerThemeToggle = document.getElementById('btnDrawerThemeToggle');
  const drawerProfileCard = document.getElementById('drawerProfileCard');

  const closeMobileDrawer = () => {
    if (mobileDropdownNav) {
      mobileDropdownNav.classList.remove('open');
      mobileDropdownNav.setAttribute('aria-hidden', 'true');
    }
    if (mobileDrawerBackdrop) mobileDrawerBackdrop.classList.remove('open');
    if (btnMobileNavToggle) btnMobileNavToggle.classList.remove('open');
  };

  const openMobileDrawer = () => {
    if (mobileDropdownNav) {
      mobileDropdownNav.classList.add('open');
      mobileDropdownNav.setAttribute('aria-hidden', 'false');
    }
    if (mobileDrawerBackdrop) mobileDrawerBackdrop.classList.add('open');
    if (btnMobileNavToggle) btnMobileNavToggle.classList.add('open');
  };

  // Menú lateral deslizable en móvil
  if (btnMobileNavToggle && mobileDropdownNav) {
    btnMobileNavToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mobileDropdownNav.classList.contains('open')) {
        closeMobileDrawer();
      } else {
        openMobileDrawer();
      }
    });
  }

  if (btnCloseMobileNav) {
    btnCloseMobileNav.addEventListener('click', closeMobileDrawer);
  }

  if (mobileDrawerBackdrop) {
    mobileDrawerBackdrop.addEventListener('click', closeMobileDrawer);
  }

  // Enlaces del menú lateral deslizable
  document.querySelectorAll('.mobile-dropdown-link').forEach(link => {
    link.addEventListener('click', () => {
      const tabId = link.dataset.tab;
      navigateToTab(tabId);
      closeMobileDrawer();
    });
  });

  // Botón Instalar App & Código QR
  if (btnDownloadApk && modalDownloadApk) {
    btnDownloadApk.addEventListener('click', () => {
      closeMobileDrawer();
      modalDownloadApk.classList.add('show');
    });
  }

  // Copiar enlace de Google Chrome desde el modal QR
  if (btnCopyGithubQrUrl && githubAppUrlBox) {
    btnCopyGithubQrUrl.addEventListener('click', () => {
      navigator.clipboard.writeText(githubAppUrlBox.textContent.trim()).then(() => {
        showToast('¡Enlace de Google Chrome copiado!');
      });
    });
  }

  // Toggle de tema desde el menú lateral móvil
  if (btnDrawerThemeToggle) {
    btnDrawerThemeToggle.addEventListener('click', () => {
      const themeBtn = document.getElementById('themeToggleBtn');
      if (themeBtn) themeBtn.click();
    });
  }

  // Tarjeta de perfil -> abrir ajuste de PIN
  if (drawerProfileCard) {
    drawerProfileCard.addEventListener('click', () => {
      const btnPin = document.getElementById('btnMobileChangePin');
      if (btnPin) btnPin.click();
    });
  }

  // Botón Instalar como App (WebAPK)
  if (btnPwaInstallPrompt) {
    btnPwaInstallPrompt.addEventListener('click', () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then((choiceResult) => {
          if (choiceResult.outcome === 'accepted') {
            showToast('¡Instalando Brizo en tu Android!');
          }
          deferredInstallPrompt = null;
        });
      } else {
        showToast('En el menú de tu navegador (3 puntos), pulsa "Instalar aplicación" o "Agregar a la pantalla principal".');
      }
    });
  }

  // Sistema de detección y aplicación de actualizaciones en 1 clic
  setupUpdateChecker(mobileDropdownNav, btnMobileNavToggle);

  if (modalMobile) {
    if (btnOpenMobile) {
      btnOpenMobile.addEventListener('click', () => {
        modalMobile.classList.add('show');
      });
    }
    if (btnSidebarMobile) {
      btnSidebarMobile.addEventListener('click', () => {
        modalMobile.classList.add('show');
      });
    }
  }

  if (btnCopy && networkUrlBox) {
    btnCopy.addEventListener('click', () => {
      navigator.clipboard.writeText(networkUrlBox.textContent).then(() => {
        showToast('¡Enlace copiado al portapapeles!');
      });
    });
  }

  // Bloquear zoom con pellizco (dos dedos) y gestos en móvil sin afectar el scroll
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) e.preventDefault();
  }, { passive: false });

  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1) e.preventDefault();
  }, { passive: false });

  document.addEventListener('gesturestart', (e) => {
    e.preventDefault();
  }, { passive: false });
}

// ====================================================================
// DETECTOR Y AUTO-APLICACIÓN DE ACTUALIZACIONES AL CONECTAR A INTERNET
// ====================================================================
const BRIZO_APP_VERSION = '2.7.0';

function compareSemver(remoteVer, localVer) {
  const r = String(remoteVer || '0.0.0').split('.').map(n => parseInt(n, 10) || 0);
  const l = String(localVer || '0.0.0').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(r.length, l.length);
  for (let i = 0; i < len; i++) {
    const rv = r[i] || 0;
    const lv = l[i] || 0;
    if (rv > lv) return 1;
    if (rv < lv) return -1;
  }
  return 0;
}

function setupUpdateChecker(mobileDropdownNav, btnMobileNavToggle) {
  const banner = document.getElementById('updateBanner');
  const notesEl = document.getElementById('updateBannerNotes');
  const btnApply = document.getElementById('btnApplyUpdate');
  const btnDismiss = document.getElementById('btnDismissUpdate');
  const btnCheckUpdate = document.getElementById('btnCheckUpdate');

  let swRegistration = null;
  let waitingWorker = null;
  let reloading = false;
  let updatingNow = false;

  const isUserEditingModal = () => !!document.querySelector('.modal-backdrop.show');

  const showUpdatePrompt = (customNotes) => {
    if (!banner) return;
    if (notesEl && customNotes) {
      notesEl.textContent = customNotes;
    }
    banner.style.display = 'flex';
  };

  const applyPendingUpdate = async (targetVersion = '') => {
    if (updatingNow || reloading) return;
    updatingNow = true;
    if (targetVersion) {
      sessionStorage.setItem('brizo_auto_updated_to', targetVersion);
    }
    if (btnApply) {
      btnApply.disabled = true;
      btnApply.textContent = 'Actualizando...';
    }
    try {
      if (waitingWorker) {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (err) {
      console.log('Update cache cleanup:', err);
    }
    setTimeout(() => {
      if (!reloading) {
        reloading = true;
        window.location.reload();
      }
    }, 450);
  };

  const triggerAutoOrBannerUpdate = (targetVersion, customNotes) => {
    const marker = targetVersion || 'sw-ready';
    const alreadyTried = sessionStorage.getItem('brizo_auto_updated_to') === marker;

    if (!isUserEditingModal() && !alreadyTried) {
      showToast(`🔄 Actualizando Brizo${targetVersion ? ' a v' + targetVersion : ''}...`);
      setTimeout(() => applyPendingUpdate(marker), 900);
    } else {
      showUpdatePrompt(customNotes);
    }
  };

  if (btnApply) {
    btnApply.addEventListener('click', () => applyPendingUpdate('manual'));
  }

  if (btnDismiss && banner) {
    btnDismiss.addEventListener('click', () => {
      banner.style.display = 'none';
    });
  }

  const checkVersionSignal = async (manual = false) => {
    if (!navigator.onLine) {
      if (manual) showToast('Sin conexión: Brizo funciona completo usando la hora de tu teléfono.');
      return;
    }
    try {
      if (swRegistration) {
        await swRegistration.update().catch(() => {});
      }
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Version endpoint unavailable');
      const data = await res.json();
      if (data && data.version && compareSemver(data.version, BRIZO_APP_VERSION) > 0) {
        triggerAutoOrBannerUpdate(
          data.version,
          data.notes || `Versión ${data.version} lista. Toca Actualizar para aplicarla.`
        );
      } else if (waitingWorker) {
        triggerAutoOrBannerUpdate('', 'Nueva versión lista en segundo plano. Toca Actualizar.');
      } else if (manual) {
        showToast(`Ya tienes la última versión (v${BRIZO_APP_VERSION})`);
      }
    } catch (err) {
      if (waitingWorker) {
        triggerAutoOrBannerUpdate('', 'Nueva versión lista. Toca Actualizar.');
      } else if (manual) {
        showToast('No se pudo conectar al servidor de actualización.');
      }
    }
  };

  if (btnCheckUpdate) {
    btnCheckUpdate.addEventListener('click', () => {
      if (mobileDropdownNav) mobileDropdownNav.classList.remove('open');
      const bdp = document.getElementById('mobileDrawerBackdrop'); if (bdp) bdp.classList.remove('open');
      if (btnMobileNavToggle) btnMobileNavToggle.classList.remove('open');
      checkVersionSignal(true);
    });
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!reloading && updatingNow) {
        reloading = true;
        window.location.reload();
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        swRegistration = reg;

        if (reg.waiting) {
          waitingWorker = reg.waiting;
          checkVersionSignal(false);
        }

        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = newWorker;
              triggerAutoOrBannerUpdate('', 'Nueva versión descargada. Toca Actualizar.');
            }
          });
        });

        checkVersionSignal(false);
      }).catch((err) => {
        console.log('SW note:', err);
      });
    });
  }

  window.addEventListener('online', () => {
    setTimeout(() => checkVersionSignal(false), 1200);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkVersionSignal(false);
    }
  });
}

// ====================================================================
// SEGURIDAD: PANTALLA DE BLOQUEO POR PIN PERSONAL
// ====================================================================
const BRIZO_DEFAULT_PIN_HASH = 'c67f385cabc8eb33';

function hashBrizoPin(pin) {
  const s = 'BRZ26:' + String(pin) + ':PIN';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function setupPinLock() {
  const overlay = document.getElementById('pinLockOverlay');
  if (!overlay) return;

  const dotsContainer = document.getElementById('pinDots');
  const dots = dotsContainer ? Array.from(dotsContainer.querySelectorAll('.pin-dot')) : [];
  const errorMsg = document.getElementById('pinErrorMsg');
  const rememberCheck = document.getElementById('pinRememberCheck');
  const clearBtn = document.getElementById('pinClearBtn');
  const backspaceBtn = document.getElementById('pinBackspaceBtn');
  const mobileDropdownNav = document.getElementById('mobileDropdownNav');
  const btnMobileNavToggle = document.getElementById('btnMobileNavToggle');

  const btnSidebarChangePin = document.getElementById('btnSidebarChangePin');
  const btnMobileChangePin = document.getElementById('btnMobileChangePin');
  const btnMobileLockApp = document.getElementById('btnMobileLockApp');
  const modalChangePin = document.getElementById('modalChangePin');
  const formChangePin = document.getElementById('formChangePin');

  let enteredPin = '';

  const getActivePinHash = () => {
    return localStorage.getItem('brizo_custom_pin_hash') || BRIZO_DEFAULT_PIN_HASH;
  };

  const renderPinDots = () => {
    dots.forEach((dot, idx) => {
      dot.classList.toggle('filled', idx < enteredPin.length);
    });
  };

  const unlockApp = () => {
    overlay.classList.add('unlocked');
    sessionStorage.setItem('brizo_pin_unlocked', '1');
    if (rememberCheck && rememberCheck.checked) {
      localStorage.setItem('brizo_pin_remember', '1');
    }
    enteredPin = '';
    if (errorMsg) errorMsg.textContent = '';
    renderPinDots();
  };

  const lockApp = () => {
    sessionStorage.removeItem('brizo_pin_unlocked');
    localStorage.removeItem('brizo_pin_remember');
    if (rememberCheck) rememberCheck.checked = false;
    enteredPin = '';
    if (errorMsg) errorMsg.textContent = '';
    renderPinDots();
    overlay.classList.remove('unlocked');
  };

  // Verificar si ya está desbloqueado en esta sesión o dispositivo recordado
  if (
    sessionStorage.getItem('brizo_pin_unlocked') === '1' ||
    localStorage.getItem('brizo_pin_remember') === '1'
  ) {
    overlay.classList.add('unlocked');
  }

  const pushDigit = (digit) => {
    if (overlay.classList.contains('unlocked') || enteredPin.length >= 4) return;
    if (errorMsg) errorMsg.textContent = '';
    enteredPin += digit;
    renderPinDots();

    if (enteredPin.length === 4) {
      if (hashBrizoPin(enteredPin) === getActivePinHash()) {
        setTimeout(unlockApp, 100);
      } else {
        if (errorMsg) errorMsg.textContent = 'PIN incorrecto. Inténtalo de nuevo.';
        if (dotsContainer) {
          dotsContainer.classList.remove('shake');
          void dotsContainer.offsetWidth;
          dotsContainer.classList.add('shake');
        }
        setTimeout(() => {
          enteredPin = '';
          renderPinDots();
        }, 320);
      }
    }
  };

  document.querySelectorAll('[data-pin-key]').forEach((btn) => {
    btn.addEventListener('click', () => pushDigit(btn.dataset.pinKey));
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      enteredPin = '';
      if (errorMsg) errorMsg.textContent = '';
      renderPinDots();
    });
  }

  if (backspaceBtn) {
    backspaceBtn.addEventListener('click', () => {
      enteredPin = enteredPin.slice(0, -1);
      if (errorMsg) errorMsg.textContent = '';
      renderPinDots();
    });
  }

  // Soporte teclado físico en computadora
  document.addEventListener('keydown', (e) => {
    if (overlay.classList.contains('unlocked')) return;
    if (/^[0-9]$/.test(e.key)) {
      pushDigit(e.key);
    } else if (e.key === 'Backspace') {
      enteredPin = enteredPin.slice(0, -1);
      renderPinDots();
    } else if (e.key === 'Escape') {
      enteredPin = '';
      renderPinDots();
    }
  });

  const openChangePinModal = () => {
    if (mobileDropdownNav) mobileDropdownNav.classList.remove('open');
    const bdp = document.getElementById('mobileDrawerBackdrop'); if (bdp) bdp.classList.remove('open');
    if (btnMobileNavToggle) btnMobileNavToggle.classList.remove('open');
    if (modalChangePin) {
      if (formChangePin) formChangePin.reset();
      modalChangePin.classList.add('show');
    }
  };

  if (btnSidebarChangePin) btnSidebarChangePin.addEventListener('click', openChangePinModal);
  if (btnMobileChangePin) btnMobileChangePin.addEventListener('click', openChangePinModal);

  if (btnMobileLockApp) {
    btnMobileLockApp.addEventListener('click', () => {
      if (mobileDropdownNav) mobileDropdownNav.classList.remove('open');
      const bdp = document.getElementById('mobileDrawerBackdrop'); if (bdp) bdp.classList.remove('open');
      if (btnMobileNavToggle) btnMobileNavToggle.classList.remove('open');
      lockApp();
    });
  }

  if (formChangePin) {
    formChangePin.addEventListener('submit', (e) => {
      e.preventDefault();
      const cur = document.getElementById('currentPinInput').value.trim();
      const nw = document.getElementById('newPinInput').value.trim();
      const conf = document.getElementById('confirmPinInput').value.trim();

      if (hashBrizoPin(cur) !== getActivePinHash()) {
        showToast('El PIN actual no es correcto.', 'error');
        return;
      }
      if (!/^[0-9]{4}$/.test(nw)) {
        showToast('El nuevo PIN debe tener exactamente 4 números.', 'error');
        return;
      }
      if (nw !== conf) {
        showToast('La confirmación del nuevo PIN no coincide.', 'error');
        return;
      }

      localStorage.setItem('brizo_custom_pin_hash', hashBrizoPin(nw));
      if (modalChangePin) modalChangePin.classList.remove('show');
      formChangePin.reset();
      showToast('PIN personal actualizado con éxito.');
    });
  }
}
