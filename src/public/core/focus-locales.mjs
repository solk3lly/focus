export const FOCUS_LOCALES = Object.freeze(["en-GB", "en-US", "id-ID", "es-ES", "fr-FR", "ru-RU"]);

const EN_BASE = {
  "nav.timer": "Timer",
  "nav.calendar": "Calendar",
  "nav.stats": "Stats",
  "nav.progress": "Progress",
  "timer.start": "Start",
  "timer.pause": "Pause",
  "timer.resume": "Resume",
  "timer.finish": "Finish",
  "timer.break": "Break",
  "settings.title": "Settings",
  "settings.save": "Save settings",
  "settings.reset": "Reset",
  "privacy.label": "Privacy mode",
  "export.csv": "Export CSV",
  "export.json": "Export JSON",
  "notification.studyComplete": "Study session complete: {duration} on {subject}.",
  "notification.breakComplete": "Break complete. Ready to resume?",
  "notification.goalReached": "Daily goal reached ({goal} min)!",
  "notification.streakAtRisk": "Your {streak}-day streak needs a session today.",
  "notification.dailyReminder": "You have not logged study time yet today.",
};

export const FOCUS_CATALOGUES = Object.freeze({
  "en-GB": EN_BASE,
  "en-US": EN_BASE,
  "id-ID": {
    "nav.timer": "Timer",
    "nav.calendar": "Kalender",
    "nav.stats": "Statistik",
    "nav.progress": "Progres",
    "timer.start": "Mulai",
    "timer.pause": "Jeda",
    "timer.resume": "Lanjutkan",
    "timer.finish": "Selesai",
    "timer.break": "Istirahat",
    "settings.title": "Pengaturan",
    "settings.save": "Simpan pengaturan",
    "settings.reset": "Reset",
    "privacy.label": "Mode privasi",
    "export.csv": "Ekspor CSV",
    "export.json": "Ekspor JSON",
    "notification.studyComplete": "Sesi selesai: {duration} untuk {subject}.",
    "notification.breakComplete": "Istirahat selesai. Siap lanjut?",
    "notification.goalReached": "Target harian tercapai ({goal} menit)!",
    "notification.streakAtRisk": "Streak {streak} hari Anda butuh sesi hari ini.",
    "notification.dailyReminder": "Anda belum belajar hari ini.",
  },
  "es-ES": {
    "nav.timer": "Temporizador",
    "nav.calendar": "Calendario",
    "nav.stats": "Estadísticas",
    "nav.progress": "Progreso",
    "timer.start": "Iniciar",
    "timer.pause": "Pausar",
    "timer.resume": "Reanudar",
    "timer.finish": "Finalizar",
    "timer.break": "Descanso",
    "settings.title": "Ajustes",
    "settings.save": "Guardar ajustes",
    "settings.reset": "Restablecer",
    "privacy.label": "Modo privacidad",
    "export.csv": "Exportar CSV",
    "export.json": "Exportar JSON",
    "notification.studyComplete": "Sesión terminada: {duration} en {subject}.",
    "notification.breakComplete": "Descanso terminado. ¿Listo para continuar?",
    "notification.goalReached": "¡Meta diaria alcanzada ({goal} min)!",
    "notification.streakAtRisk": "Tu racha de {streak} días necesita una sesión hoy.",
    "notification.dailyReminder": "Aún no has registrado estudio hoy.",
  },
  "fr-FR": {
    "nav.timer": "Minuteur",
    "nav.calendar": "Calendrier",
    "nav.stats": "Statistiques",
    "nav.progress": "Progrès",
    "timer.start": "Démarrer",
    "timer.pause": "Pause",
    "timer.resume": "Reprendre",
    "timer.finish": "Terminer",
    "timer.break": "Pause",
    "settings.title": "Paramètres",
    "settings.save": "Enregistrer",
    "settings.reset": "Réinitialiser",
    "privacy.label": "Mode confidentialité",
    "export.csv": "Exporter CSV",
    "export.json": "Exporter JSON",
    "notification.studyComplete": "Session terminée : {duration} sur {subject}.",
    "notification.breakComplete": "Pause terminée. Prêt à reprendre ?",
    "notification.goalReached": "Objectif quotidien atteint ({goal} min) !",
    "notification.streakAtRisk": "Votre série de {streak} jours a besoin d'une session aujourd'hui.",
    "notification.dailyReminder": "Vous n'avez pas encore étudié aujourd'hui.",
  },
  "ru-RU": {
    "nav.timer": "Таймер",
    "nav.calendar": "Календарь",
    "nav.stats": "Статистика",
    "nav.progress": "Прогресс",
    "timer.start": "Старт",
    "timer.pause": "Пауза",
    "timer.resume": "Продолжить",
    "timer.finish": "Завершить",
    "timer.break": "Перерыв",
    "settings.title": "Настройки",
    "settings.save": "Сохранить",
    "settings.reset": "Сбросить",
    "privacy.label": "Режим приватности",
    "export.csv": "Экспорт CSV",
    "export.json": "Экспорт JSON",
    "notification.studyComplete": "Сессия завершена: {duration} ({subject}).",
    "notification.breakComplete": "Перерыв окончен. Готовы продолжить?",
    "notification.goalReached": "Дневная цель достигнута ({goal} мин)!",
    "notification.streakAtRisk": "Вашей серии ({streak} дн.) нужна сессия сегодня.",
    "notification.dailyReminder": "Сегодня вы ещё не занимались.",
  },
});

export function formatNotificationTemplate(template, vars = {}) {
  return String(template ?? "").replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => (
    Object.hasOwn(vars, key) && vars[key] != null ? String(vars[key]) : ""
  ));
}

export function tFocus(key, params = {}, {focusLocale = "follow", accountLocale = "en-GB"} = {}) {
  const chosen = focusLocale && focusLocale !== "follow" ? focusLocale : accountLocale;
  const catalogue = FOCUS_CATALOGUES[chosen] ?? FOCUS_CATALOGUES["en-GB"];
  const raw = catalogue[key] ?? FOCUS_CATALOGUES["en-GB"][key] ?? key;
  return formatNotificationTemplate(raw, params);
}

function parseMinutes(hhmm) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(hhmm ?? ""));
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function isQuietHours(currentTime, quietHours = {}) {
  if (!quietHours?.enabled) return false;
  const now = parseMinutes(currentTime);
  const start = parseMinutes(quietHours.start);
  const end = parseMinutes(quietHours.end);
  if (now === null || start === null || end === null || start === end) return false;
  return start < end ? (now >= start && now < end) : (now >= start || now < end);
}
