import {formatTimeOffset, getActiveTimeZone, timeZoneOffsetMs} from "../../shared/data.mjs";
import {tSettings} from "../../shared/settings-locales.mjs";

export function parseClockMinutes(hhmm) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm ?? "").trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function currentClockInTimeZone(timeZone = getActiveTimeZone(), now = Date.now()) {
  const ms = now instanceof Date ? now.getTime() : Number(now);
  const offset = timeZoneOffsetMs(ms, timeZone);
  return formatTimeOffset(ms, offset);
}

export function isQuietHours(currentTimeOrOptions, quietHours = {}) {
  if (!quietHours?.enabled) return false;
  let hhmm = "";
  if (typeof currentTimeOrOptions === "string") {
    hhmm = currentTimeOrOptions;
  } else if (currentTimeOrOptions instanceof Date || typeof currentTimeOrOptions === "number") {
    hhmm = currentClockInTimeZone(getActiveTimeZone(), currentTimeOrOptions);
  } else if (currentTimeOrOptions && typeof currentTimeOrOptions === "object") {
    hhmm = currentClockInTimeZone(
      currentTimeOrOptions.timeZone ?? getActiveTimeZone(),
      currentTimeOrOptions.now ?? Date.now(),
    );
  } else {
    hhmm = currentClockInTimeZone();
  }
  const nowMin = parseClockMinutes(hhmm);
  const startMin = parseClockMinutes(quietHours.start);
  const endMin = parseClockMinutes(quietHours.end);
  if (nowMin === null || startMin === null || endMin === null || startMin === endMin) return false;
  return startMin < endMin ? (nowMin >= startMin && nowMin < endMin) : (nowMin >= startMin || nowMin < endMin);
}

export function defaultNotificationText(kind, locale = "en-GB") {
  if (kind === "break") return tSettings(locale, "notificationBreakDefault");
  if (kind === "overtime") return tSettings(locale, "notificationOvertimeDefault");
  return tSettings(locale, "notificationStudyDefault");
}

export function resolveNotificationBody(kind, settings = {}) {
  const locale = settings.locale || "en-GB";
  if (kind === "study") {
    const custom = String(settings.studyCompleteMessage ?? "").trim();
    return custom || defaultNotificationText("study", locale);
  }
  if (kind === "break") {
    const custom = String(settings.breakCompleteMessage ?? "").trim();
    return custom || defaultNotificationText("break", locale);
  }
  return defaultNotificationText("overtime", locale);
}

export function isNotificationEnabledForKind(kind, settings = {}) {
  if (kind === "study") return settings.studyCompleteNotification !== false;
  if (kind === "break") return settings.breakCompleteNotification !== false;
  if (kind === "overtime") return settings.overtimeMode === "notify";
  return false;
}

export function dispatchWebNotification({
  kind = "study",
  title = "Focus",
  body = null,
  settings = {},
  now = Date.now(),
  timeZone = getActiveTimeZone(),
  NotificationCtor = globalThis.Notification,
  isDesktop = Boolean(globalThis.focusDesktop),
} = {}) {
  // Desktop uses native Rust notify-send exclusively to prevent duplicate notifications.
  if (isDesktop) return {sent: false, reason: "desktop"};
  if (!settings.browserNotifications) return {sent: false, reason: "disabled"};
  if (!isNotificationEnabledForKind(kind, settings)) return {sent: false, reason: "kind-disabled"};
  if (isQuietHours({now, timeZone}, settings.quietHours)) return {sent: false, reason: "quiet-hours"};
  if (typeof NotificationCtor !== "function" || NotificationCtor.permission !== "granted") {
    return {sent: false, reason: "permission"};
  }
  const message = body ?? resolveNotificationBody(kind, settings);
  try {
    new NotificationCtor(title, {body: message});
    return {sent: true, body: message};
  } catch {
    return {sent: false, reason: "error"};
  }
}
