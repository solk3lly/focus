export const MIN_COUNTDOWN_MINUTES = 1;
export const MAX_COUNTDOWN_MINUTES = 720;
export const MIN_WORK_MINUTES = 1;
export const MAX_WORK_MINUTES = 240;
export const MIN_REST_MINUTES = 0;
export const MAX_REST_MINUTES = 180;

export function isCountdownDuration(minutes) {
  return Number.isSafeInteger(minutes) && minutes >= MIN_COUNTDOWN_MINUTES && minutes <= MAX_COUNTDOWN_MINUTES;
}
