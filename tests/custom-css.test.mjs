import assert from "node:assert/strict";
import test from "node:test";
import {ALLOWED_CUSTOM_CSS_TOKENS, parseCustomCssTokens} from "../src/shared/custom-css.mjs";

test("parseCustomCssTokens serializes allowlisted token declarations safely", () => {
  const result = parseCustomCssTokens("/* subtle */\n--accent: #0f766e;\n--r-control: 6px;");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.tokens, {"--accent": "#0f766e", "--r-control": "6px"});
  assert.equal(result.cssText, ":root {\n  --accent: #0f766e;\n  --r-control: 6px;\n}");
  assert.ok(ALLOWED_CUSTOM_CSS_TOKENS.has("--accent"));
  assert.ok(ALLOWED_CUSTOM_CSS_TOKENS.has("--glass-opacity"));
});

test("parseCustomCssTokens rejects selector breakouts, external URLs, @import, and unknown tokens", () => {
  const cases = [
    "} body { display: none; }",
    "--canvas: url(https://evil.example/x.png);",
    "@import 'https://evil.example/a.css';",
    "@font-face { font-family: evil; src: url(x); }",
    "--accent: expression(alert(1));",
    "--accent: javascript:alert(1);",
    "--unknown-token: 1px;",
    "--accent: red; background: black;",
  ];
  for (const input of cases) {
    const result = parseCustomCssTokens(input);
    assert.ok(result.errors.length > 0, `expected error for: ${input}`);
    assert.doesNotMatch(result.cssText, /body\s*\{|evil\.example|@import|@font-face|expression|javascript:|--unknown-token|background:/i);
  }
});

test("parseCustomCssTokens enforces byte length and token count limits", () => {
  const oversized = "--accent: #0f766e;\n".repeat(500);
  const resSize = parseCustomCssTokens(oversized);
  assert.ok(resSize.errors.some(e => /8192|size|large/i.test(e.message)));
  assert.equal(resSize.cssText, "");

  const tooMany = Array.from({length: 65}, (_, i) => `--accent: #0000${String(i % 10).padStart(2, "0")};`).join("\n");
  const resCount = parseCustomCssTokens(tooMany);
  assert.ok(resCount.errors.some(e => /64|limit|many/i.test(e.message)));
});

test("parseCustomCssTokens returns empty output for blank input", () => {
  const result = parseCustomCssTokens("   /* comment only */  ");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.tokens, {});
  assert.equal(result.cssText, "");
});
