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
  SETTINGS: 'brizo_settings'
};

let state = {
  dailyTasks: [],
  weeklyGoals: [],
  monthlyGoals: [],
  subjects: [],
  studyBlocks: [],
  uniTasks: [],
  alarms: [],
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

// --- NOTIFICACIONES NATIVAS DEL NAVEGADOR ---
function initDesktopNotifications() {
  if ("Notification" in window) {
    if (Notification.permission === "default") {
      Notification.requestPermission().then(permission => {
        state.settings.desktopNotifications = (permission === "granted");
        saveState();
      });
    } else if (Notification.permission === "granted") {
      state.settings.desktopNotifications = true;
    }
  }
}

function showSystemNotification(title, body) {
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(title, {
        body: body,
        icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%233b82f6'><circle cx='12' cy='12' r='10'/></svg>"
      });
    } catch (e) {
      console.warn("Notification error", e);
    }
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
    const sett = localStorage.getItem(STORAGE_KEYS.SETTINGS);

    if (daily) state.dailyTasks = JSON.parse(daily);
    if (weekly) state.weeklyGoals = JSON.parse(weekly);
    if (monthly) state.monthlyGoals = JSON.parse(monthly);
    if (subs) state.subjects = JSON.parse(subs);
    if (blocks) state.studyBlocks = JSON.parse(blocks);
    if (uni) state.uniTasks = JSON.parse(uni);
    if (alarms) state.alarms = JSON.parse(alarms);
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

function startLiveEngine() {
  lastRenderedDateISO = getTodayISOString();
  updateConnectionStatusUI();
  window.addEventListener('online', updateConnectionStatusUI);
  window.addEventListener('offline', updateConnectionStatusUI);
  updateLiveClockAndAlerts();
  setInterval(updateLiveClockAndAlerts, 1000);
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
    if (!goal.completed && goal.dueDate === todayISO && goal.dueTime === currentTime24) {
      const alertKey = `goal_${goal.id}_${currentTime24}`;
      if (!firedAlertsThisMinute.has(alertKey)) {
        firedAlertsThisMinute.add(alertKey);
        triggerLiveAlert({
          title: '¡META PROGRAMADA PARA CUMPLIR!',
          taskName: goal.title,
          timeText: `${goal.dueDate} • ${formatTime12h(goal.dueTime)}`,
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
  
  // Sonido
  playAlarmSound();

  // Notificación de escritorio si está permitida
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

    // Indicadores de tareas y metas
    const dayTasks = state.dailyTasks.filter(t => t.repeatDaily || t.date === dateStr);
    const dayWeekly = state.weeklyGoals.filter(g => g.dueDate === dateStr);
    const dayMonthly = state.monthlyGoals.filter(g => g.dueDate === dateStr);
    const dayUniTasks = state.uniTasks.filter(u => u.dueDate === dateStr);

    let dotsHtml = '<div class="cal-dots">';
    if (dayTasks.length > 0) dotsHtml += '<span class="cal-dot cal-dot-daily" title="Tareas diarias"></span>';
    if (dayWeekly.length > 0) dotsHtml += '<span class="cal-dot cal-dot-weekly" title="Meta semanal"></span>';
    if (dayMonthly.length > 0) dotsHtml += '<span class="cal-dot cal-dot-monthly" title="Meta mensual"></span>';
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

  // Renderizar lista del día seleccionado
  renderSelectedCalendarDayTasks();

  // Renderizar metas semanales y mensuales
  renderGoalsList();
}

function selectCalendarDate(dateStr) {
  selectedCalendarDay = dateStr;
  renderCalendar();
}

function renderSelectedCalendarDayTasks() {
  const titleEl = document.getElementById('calSelectedDayTitle');
  const listEl = document.getElementById('calDayTasksList');
  if (!titleEl || !listEl) return;

  const [y, m, d] = selectedCalendarDay.split('-');
  titleEl.textContent = `Tareas del ${d}/${m}/${y}`;

  const tasks = getTasksForDate(selectedCalendarDay);
  const weeklyDue = state.weeklyGoals.filter(g => g.dueDate === selectedCalendarDay);
  const monthlyDue = state.monthlyGoals.filter(g => g.dueDate === selectedCalendarDay);
  const uniTasks = state.uniTasks.filter(u => u.dueDate === selectedCalendarDay);

  if (tasks.length === 0 && weeklyDue.length === 0 && monthlyDue.length === 0 && uniTasks.length === 0) {
    listEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.88rem; padding: 12px 0;">No hay tareas registradas para este día.</div>`;
    return;
  }

  let html = '';
  tasks.forEach(t => {
    html += `
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--border);">
        <div style="display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 160px; overflow-wrap: anywhere;">
          <input type="checkbox" ${t.completed ? 'checked' : ''} onchange="toggleTaskCompleted('${t.id}')">
          <span style="font-size: 0.88rem; ${t.completed ? 'text-decoration: line-through; color: var(--text-muted);' : ''}">${escapeHtml(t.title)}</span>
        </div>
        <span style="font-size: 0.78rem; color: #60a5fa; font-weight: 600;">${formatTime12h(t.startTime)}</span>
      </div>
    `;
  });

  uniTasks.forEach(u => {
    html += `
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--border);">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; flex: 1 1 160px; overflow-wrap: anywhere;">
          <span class="badge badge-accent">Universidad</span>
          <span style="font-size: 0.88rem;">${escapeHtml(u.title)}</span>
        </div>
        <span style="font-size: 0.78rem; color: var(--warning);">${formatTime12h(u.dueTime)}</span>
      </div>
    `;
  });

  weeklyDue.concat(monthlyDue).forEach(g => {
    const isWeekly = state.weeklyGoals.some(w => w.id === g.id);
    html += `
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--border);">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; flex: 1 1 160px; overflow-wrap: anywhere;">
          <span class="badge ${isWeekly ? 'badge-success' : 'badge-warning'}">${isWeekly ? 'Semanal' : 'Mensual'}</span>
          <span style="font-size: 0.88rem; ${g.completed ? 'text-decoration: line-through; color: var(--text-muted);' : ''}">${escapeHtml(g.title)}</span>
        </div>
        <span style="font-size: 0.78rem; color: var(--electric); font-weight: 600;">${g.dueTime ? formatTime12h(g.dueTime) : ''}</span>
      </div>
    `;
  });

  listEl.innerHTML = html;
}

function formatGoalScheduleLabel(g) {
  const parts = [];
  if (g.dueDate) parts.push(`📅 ${g.dueDate}`);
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

// LÓGICA DE CRONÓMETRO, TEMPORIZADOR Y POMODORO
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

  function applyCountdownInputs() {
    if (countdownIsRunning) return;
    countdownTotalSeconds = readCountdownConfigSeconds();
    countdownRemainingSeconds = countdownTotalSeconds;
    if (timerMode === 'countdown') {
      updateCountdownDisplay();
    }
  }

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
      lapsContainer.style.display = 'none';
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
      lapsContainer.style.display = 'none';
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
      lapsContainer.style.display = 'none';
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
    stopwatchLaps = [];
    setCountdownInputsDisabled(false);
    btnStart.textContent = 'Iniciar';
    btnStart.classList.replace('btn-danger', 'btn-success');
    btnLap.disabled = true;
  }

  function updateStopwatchDisplay() {
    const totalMs = stopwatchElapsedTime;
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const hundredths = Math.floor((totalMs % 1000) / 10);
    display.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
  }

  function updatePomodoroDisplay() {
    const minutes = Math.floor(pomodoroRemainingSeconds / 60);
    const seconds = pomodoroRemainingSeconds % 60;
    display.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  btnStart.addEventListener('click', () => {
    getAudioContext(); // Desbloquear audio en clic
    if (timerMode === 'stopwatch') {
      if (!stopwatchIsRunning) {
        stopwatchIsRunning = true;
        stopwatchStartTime = performance.now() - stopwatchElapsedTime;
        stopwatchTimer = setInterval(() => {
          stopwatchElapsedTime = performance.now() - stopwatchStartTime;
          updateStopwatchDisplay();
        }, 30);
        btnStart.textContent = 'Pausar';
        btnStart.classList.replace('btn-success', 'btn-danger');
        btnLap.disabled = false;
      } else {
        stopwatchIsRunning = false;
        clearInterval(stopwatchTimer);
        btnStart.textContent = 'Reanudar';
        btnStart.classList.replace('btn-danger', 'btn-success');
        btnLap.disabled = true;
      }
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
        const endTs = Date.now() + countdownRemainingSeconds * 1000;
        btnStart.textContent = 'Pausar';
        btnStart.classList.replace('btn-success', 'btn-danger');
        countdownTimer = setInterval(() => {
          const secsLeft = Math.max(0, Math.ceil((endTs - Date.now()) / 1000));
          countdownRemainingSeconds = secsLeft;
          updateCountdownDisplay();
          if (secsLeft <= 0) {
            clearInterval(countdownTimer);
            countdownIsRunning = false;
            setCountdownInputsDisabled(false);
            btnStart.textContent = 'Iniciar';
            btnStart.classList.replace('btn-danger', 'btn-success');
            playAlarmSound();
            triggerLiveAlert({
              title: '¡TEMPORIZADOR FINALIZADO!',
              taskName: 'Cuenta regresiva completada',
              timeText: 'El tiempo configurado ha terminado',
              isAlarm: true
            });
          }
        }, 250);
      } else {
        countdownIsRunning = false;
        clearInterval(countdownTimer);
        setCountdownInputsDisabled(false);
        btnStart.textContent = 'Reanudar';
        btnStart.classList.replace('btn-danger', 'btn-success');
      }
    } else {
      // Pomodoro
      if (!pomodoroIsRunning) {
        pomodoroIsRunning = true;
        const endTs = Date.now() + pomodoroRemainingSeconds * 1000;
        btnStart.textContent = 'Pausar';
        btnStart.classList.replace('btn-success', 'btn-danger');
        pomodoroTimer = setInterval(() => {
          const secsLeft = Math.max(0, Math.ceil((endTs - Date.now()) / 1000));
          pomodoroRemainingSeconds = secsLeft;
          updatePomodoroDisplay();
          if (secsLeft <= 0) {
            clearInterval(pomodoroTimer);
            pomodoroIsRunning = false;
            btnStart.textContent = 'Iniciar';
            btnStart.classList.replace('btn-danger', 'btn-success');
            playAlarmSound();
            triggerLiveAlert({
              title: '¡SESIÓN POMODORO COMPLETADA!',
              taskName: '25 minutos de concentración cumplidos',
              timeText: 'Toma un descanso merecido de 5 minutos',
              isAlarm: true
            });
          }
        }, 250);
      } else {
        pomodoroIsRunning = false;
        clearInterval(pomodoroTimer);
        btnStart.textContent = 'Reanudar';
        btnStart.classList.replace('btn-danger', 'btn-success');
      }
    }
  });

  btnLap.addEventListener('click', () => {
    if (timerMode === 'stopwatch' && stopwatchIsRunning) {
      stopwatchLaps.unshift(display.textContent);
      lapsContainer.style.display = 'block';
      lapsList.innerHTML = stopwatchLaps.map((lap, index) => `
        <div class="lap-row">
          <span>Vuelta ${stopwatchLaps.length - index}</span>
          <span style="font-weight: 700; color: #38bdf8;">${lap}</span>
        </div>
      `).join('');
    }
  });

  btnReset.addEventListener('click', () => {
    resetAllStopwatchState();
    if (timerMode === 'stopwatch') {
      display.textContent = '00:00.00';
      if (lapsList) lapsList.innerHTML = '';
      if (lapsContainer) lapsContainer.style.display = 'none';
    } else if (timerMode === 'countdown') {
      applyCountdownInputs();
    } else {
      pomodoroRemainingSeconds = 25 * 60;
      updatePomodoroDisplay();
    }
  });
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

  // Modales Metas (Diaria, Semanal o Mensual con Fecha y Hora)
  const btnOpenWeekly = document.getElementById('btnOpenWeeklyModal');
  const btnOpenMonthly = document.getElementById('btnOpenMonthlyModal');
  const modalGoal = document.getElementById('modalGoal');
  const modalGoalTitle = document.getElementById('modalGoalTitle');
  const goalTypeInput = document.getElementById('goalTypeInput');
  const goalDateGroup = document.getElementById('goalDateGroup');
  const goalDateInput = document.getElementById('goalDateInput');
  const goalTimeInput = document.getElementById('goalTimeInput');

  function updateGoalModalFieldsByType() {
    if (!goalTypeInput) return;
    const type = goalTypeInput.value;
    if (type === 'daily') {
      if (goalDateGroup) goalDateGroup.style.display = 'none';
      if (modalGoalTitle) modalGoalTitle.textContent = 'Nueva Tarea / Meta Diaria';
    } else {
      if (goalDateGroup) goalDateGroup.style.display = 'flex';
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
    if (goalTypeInput) goalTypeInput.value = defaultType;
    if (goalDateInput && !goalDateInput.value) goalDateInput.value = selectedCalendarDay || getTodayISOString();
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
        const newGoal = {
          id: 'g_' + Date.now(),
          title,
          dueDate,
          dueTime,
          priority,
          completed: false
        };
        if (type === 'weekly') {
          state.weeklyGoals.push(newGoal);
        } else {
          state.monthlyGoals.push(newGoal);
        }
        showToast('Meta agregada correctamente');
      }

      saveState();
      renderAllViews();
      modalGoal.classList.remove('show');
      formGoal.reset();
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
const BRIZO_APP_VERSION = '2.6.0';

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
