import assert from "node:assert/strict";
import test from "node:test";
import {SETTINGS_REGISTRY, SETTINGS_SECTIONS, locales} from "../src/shared/settings-registry.mjs";
import {
  SETTINGS_CATALOGUES,
  getCategoryMeta,
  getChoiceLabel,
  getSettingMeta,
  searchLocalizedSettings,
  tSettings,
} from "../src/shared/settings-locales.mjs";
import {
  dispatchWebNotification,
  isQuietHours,
  resolveNotificationBody,
} from "../src/public/core/notifications.mjs";

function flatten(obj, prefix = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) Object.assign(out, flatten(v, path));
    else out[path] = v;
  }
  return out;
}

test("settings-locales has 100% key parity across all 6 languages and zero abbreviations", () => {
  assert.deepEqual(Object.keys(SETTINGS_CATALOGUES), locales);
  const baseFlat = flatten(SETTINGS_CATALOGUES["en-GB"]);
  const baseKeys = Object.keys(baseFlat).sort();

  const forbiddenAbbrev = /\b(UI|UX|CSS|JSON|ID|IDs|URL|SQL|TTS|PDF|PNG|SVG|API|OS|app|apps|mins|secs|hrs|px|bg|fg|nav|stats|prefs|config|sync|misc|info|avg|desc|btn|kbd|dlg|chk|24h|12h|1h|30m|1\.5h|1j)\b/i;

  for (const loc of locales) {
    const flat = flatten(SETTINGS_CATALOGUES[loc]);
    assert.deepEqual(Object.keys(flat).sort(), baseKeys, `key mismatch for ${loc}`);
    for (const [k, val] of Object.entries(flat)) {
      assert.equal(typeof val, "string", `${loc}:${k} must be a string`);
      assert.ok(val.trim().length > 0, `${loc}:${k} must be non-empty`);
      // Strip template placeholders like {min}/{max} before abbreviation lint
      const visible = val.replace(/\{[a-zA-Z0-9_]+\}/g, "10");
      assert.doesNotMatch(visible, forbiddenAbbrev, `Abbreviation found in ${loc} at ${k}: "${val}"`);
    }
  }

  // Every section and every setting has complete localized metadata and choice labels
  for (const loc of locales) {
    for (const sec of SETTINGS_SECTIONS) {
      const meta = getCategoryMeta(loc, sec.id);
      assert.ok(meta.name && meta.description, `Missing category meta for ${loc}:${sec.id}`);
    }
    for (const def of SETTINGS_REGISTRY) {
      const meta = getSettingMeta(loc, def.key);
      assert.ok(meta.label && meta.description, `Missing setting meta for ${loc}:${def.key}`);
      for (const choice of def.choices ?? []) {
        const lbl = getChoiceLabel(loc, def.key, choice);
        assert.ok(lbl && (typeof choice === "number" || lbl !== String(choice)), `Untranslated choice ${loc}:${def.key}:${choice}`);
      }
    }
  }

  // Verify accurate British vs American English spelling distinction
  assert.match(getSettingMeta("en-GB", "appearance").label, /Colour/);
  assert.match(getSettingMeta("en-US", "appearance").label, /Color/);
  assert.match(getSettingMeta("en-GB", "overtimeMode").label, /Behaviour/);
  assert.match(getSettingMeta("en-US", "overtimeMode").label, /Behavior/);

  // Localized search finds Indonesian and English terms cleanly
  assert.ok(searchLocalizedSettings("kontras", "id-ID").some(d => d.key === "contrast"));
  assert.ok(searchLocalizedSettings("quiet", "en-GB").some(d => d.key === "quietHours"));
});

test("isQuietHours handles overnight windows, same-day windows, and Focus time zones accurately", () => {
  const overnight = {enabled: true, start: "22:00", end: "07:00"};
  assert.equal(isQuietHours("23:15", overnight), true);
  assert.equal(isQuietHours("06:59", overnight), true);
  assert.equal(isQuietHours("07:00", overnight), false);
  assert.equal(isQuietHours("08:00", overnight), false);
  assert.equal(isQuietHours("23:15", {...overnight, enabled: false}), false);

  // 15:30 UTC is 22:30 in Asia/Jakarta (UTC+7) -> inside quiet hours!
  const utc1530 = Date.parse("2026-12-20T15:30:00Z");
  assert.equal(isQuietHours({now: utc1530, timeZone: "Asia/Jakarta"}, overnight), true);
  assert.equal(isQuietHours({now: utc1530, timeZone: "UTC"}, overnight), false);
});

test("dispatchWebNotification enforces quiet hours, localized defaults, and Desktop deduplication", () => {
  const sent = [];
  class FakeNotification {
    static permission = "granted";
    constructor(title, opts) { sent.push({title, body: opts.body}); }
  }
  const settings = {
    locale: "id-ID",
    browserNotifications: true,
    studyCompleteNotification: true,
    studyCompleteMessage: "",
    breakCompleteNotification: true,
    breakCompleteMessage: "Waktunya fokus lagi!",
    overtimeMode: "notify",
    quietHours: {enabled: true, start: "22:00", end: "07:00"},
  };

  // Suppressed on Focus Desktop (Rust handles notify-send)
  const desk = dispatchWebNotification({
    kind: "study",
    settings,
    now: Date.parse("2026-12-20T05:00:00Z"),
    timeZone: "Asia/Jakarta",
    NotificationCtor: FakeNotification,
    isDesktop: true,
  });
  assert.equal(desk.sent, false);
  assert.equal(desk.reason, "desktop");

  // Suppressed during quiet hours (22:30 WIB)
  const quiet = dispatchWebNotification({
    kind: "study",
    settings,
    now: Date.parse("2026-12-20T15:30:00Z"),
    timeZone: "Asia/Jakarta",
    NotificationCtor: FakeNotification,
    isDesktop: false,
  });
  assert.equal(quiet.sent, false);
  assert.equal(quiet.reason, "quiet-hours");

  // Fires outside quiet hours (12:00 WIB) with localized default Indonesian copy
  const okStudy = dispatchWebNotification({
    kind: "study",
    settings,
    now: Date.parse("2026-12-20T05:00:00Z"),
    timeZone: "Asia/Jakarta",
    NotificationCtor: FakeNotification,
    isDesktop: false,
  });
  assert.equal(okStudy.sent, true);
  assert.equal(sent.at(-1).body, tSettings("id-ID", "notificationStudyDefault"));

  // Custom break message overrides default
  assert.equal(resolveNotificationBody("break", settings), "Waktunya fokus lagi!");
});
