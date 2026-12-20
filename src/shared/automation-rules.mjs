const VALID_TRIGGERS = new Set(["session-saved", "break-ended", "timer-started", "goal-reached", "day-start"]);
const VALID_OPS = new Set([">=", "<=", "==", "!=", "includes"]);
const VALID_ACTIONS = new Set(["suggest-break", "flag-review", "switch-profile", "show-tip", "add-task-draft"]);

export function validateAutomationRule(rule) {
  if (!rule || typeof rule !== "object") return {ok: false, reason: "Rule must be an object."};
  if (typeof rule.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(rule.id)) return {ok: false, reason: "Invalid rule id."};
  if (typeof rule.name !== "string" || !rule.name.trim() || rule.name.length > 80) return {ok: false, reason: "Invalid rule name."};
  if (!VALID_TRIGGERS.has(rule.trigger)) return {ok: false, reason: "Invalid trigger."};
  if (!Array.isArray(rule.when) || rule.when.length > 8) return {ok: false, reason: "Invalid conditions."};
  for (const cond of rule.when) {
    if (!cond || typeof cond.field !== "string" || !/^[a-zA-Z0-9_]{1,40}$/.test(cond.field)) return {ok: false, reason: "Invalid condition field."};
    if (!VALID_OPS.has(cond.op)) return {ok: false, reason: "Invalid condition operator."};
  }
  if (!rule.action || typeof rule.action !== "object" || !VALID_ACTIONS.has(rule.action.type)) {
    return {ok: false, reason: "Invalid action type."};
  }
  return {ok: true, rule};
}

function matchesCondition(cond, payload) {
  const actual = payload?.[cond.field];
  if (cond.op === ">=") return Number(actual) >= Number(cond.value);
  if (cond.op === "<=") return Number(actual) <= Number(cond.value);
  if (cond.op === "==") return actual === cond.value;
  if (cond.op === "!=") return actual !== cond.value;
  if (cond.op === "includes") {
    return typeof actual === "string"
      ? actual.toLowerCase().includes(String(cond.value ?? "").toLowerCase())
      : Array.isArray(actual) && actual.includes(cond.value);
  }
  return false;
}

export function evaluateAutomationRules(rules = [], trigger, payload = {}) {
  if (!Array.isArray(rules) || !VALID_TRIGGERS.has(trigger)) return [];
  const fired = [];
  for (const rule of rules) {
    if (!rule?.enabled || rule.trigger !== trigger) continue;
    if (!validateAutomationRule(rule).ok) continue;
    if (rule.when.every(cond => matchesCondition(cond, payload))) {
      fired.push({ruleId: rule.id, action: structuredClone(rule.action)});
    }
  }
  return fired;
}
