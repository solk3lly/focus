import {readMigrated, writeCanonical} from "./storage.mjs";

export const INTENTION_PROMPTS = Object.freeze([
  "What will you study?",
  "Which topic will you review?",
  "Which problem will you solve?",
  "What will you read?",
  "What will you write?",
  "What will you practice?",
  "Which notes will you check?",
  "Which question will you answer?",
  "What will you memorize?",
  "Which exercise will you repeat?",
  "What will you finish?",
  "Which mistake will you correct?",
  "What will you revise?",
  "Which chapter will you read?",
  "What will you summarize?",
  "Which assignment will you start?",
  "What will you work on first?",
  "Which example will you explain?",
  "What do you want to understand?",
  "Which term will you look up?",
  "What will you check before you finish?",
  "Which topic needs more practice?",
  "Which lesson will you review?",
  "Which section will you outline?",
  "What will you test yourself on?",
  "Which draft will you edit?",
  "Which formula will you practice?",
  "What will you put in your notes?",
  "Which result will you verify?",
  "What can you complete in this session?",
]);

const bagKey = "focus:intentionPromptBag";
const lastKey = "focus:intentionPromptLast";
const textKey = "focus:intentionText";

function browserStorage(name) {
  try {
    return globalThis[name];
  } catch {
    return undefined;
  }
}

function isPromptIndex(value) {
  return Number.isInteger(value) && value >= 0 && value < INTENTION_PROMPTS.length;
}

function decodePromptBag(raw) {
  const value = JSON.parse(raw);
  const valid = Array.isArray(value) && value.every(isPromptIndex) && new Set(value).size === value.length;
  return {valid, value};
}

function decodeLastPrompt(raw) {
  const value = JSON.parse(raw);
  return {valid: isPromptIndex(value), value};
}

function rawText(value) {
  return value;
}

export function pickNextIntentionPrompt(bag, lastIndex, random = Math.random) {
  let remaining = Array.isArray(bag) ? [...new Set(bag)].filter(index => isPromptIndex(index) && index !== lastIndex) : [];
  if (remaining.length === 0) {
    remaining = INTENTION_PROMPTS.map((_, index) => index);
    for (let index = remaining.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      [remaining[index], remaining[other]] = [remaining[other], remaining[index]];
    }
    if (remaining[0] === lastIndex) [remaining[0], remaining[1]] = [remaining[1], remaining[0]];
  }
  const [index, ...nextBag] = remaining;
  return {index, bag: nextBag};
}

export function createIntention({
  localStorage = browserStorage("localStorage"),
  sessionStorage = browserStorage("sessionStorage"),
  random = Math.random,
  onStorageError = () => {},
} = {}) {
  let bag = readMigrated({storage: localStorage, key: bagKey, legacyKeys: ["undertone.intentionPromptBag"], decode: decodePromptBag, fallback: []});
  let index = readMigrated({storage: localStorage, key: lastKey, legacyKeys: ["undertone.intentionPromptLast"], decode: decodeLastPrompt});
  let text = readMigrated({
    storage: sessionStorage, key: textKey, legacyKeys: ["undertone.intentionText"], fallback: "",
    decode: value => ({valid: typeof value === "string", value}), encode: rawText,
  });
  let cleared = false;

  function rotate() {
    ({index, bag} = pickNextIntentionPrompt(bag, index, random));
    const bagSaved = writeCanonical({storage: localStorage, key: bagKey, value: bag});
    const lastSaved = writeCanonical({storage: localStorage, key: lastKey, value: index});
    if (!bagSaved || !lastSaved) onStorageError("intention");
  }

  function read() {
    return {text, prompt: INTENTION_PROMPTS[index]};
  }

  function setText(value) {
    cleared = value === "" && (cleared || text !== "");
    text = value;
    const saved = writeCanonical({storage: sessionStorage, key: textKey, value, encode: rawText});
    if (!saved) onStorageError("intention");
    return read();
  }

  function rotateIfCleared() {
    if (cleared) rotate();
    cleared = false;
    return read();
  }

  if (text) index ??= 0;
  else rotate();
  return {read, setText, rotateIfCleared};
}

export function installIntention({bar, input, clear, intention = createIntention(), announce = () => {}}) {
  const {text, prompt} = intention.read();
  input.value = input.maxLength >= 0 ? text.slice(0, input.maxLength) : text;
  input.placeholder = prompt;
  clear.hidden = !input.value;

  function update() {
    intention.setText(input.value);
    clear.hidden = !input.value;
  }

  function rotate() {
    input.placeholder = intention.rotateIfCleared().prompt;
  }

  function clearText() {
    input.value = "";
    update();
    rotate();
    input.focus();
    announce("You cleared the session intention.");
  }

  input.addEventListener("input", update);
  input.addEventListener("blur", rotate);
  clear.addEventListener("click", clearText);

  return {
    focus() { if (!bar.hidden) input.focus(); },
    setVisible(visible) { bar.hidden = !visible; },
    dispose() {
      input.removeEventListener("input", update);
      input.removeEventListener("blur", rotate);
      clear.removeEventListener("click", clearText);
    },
  };
}
