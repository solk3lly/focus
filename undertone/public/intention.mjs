import {readJSONPreference, readPreference, writePreference} from './player-state.mjs';

export const INTENTION_PROMPTS = Object.freeze([
  'Working on…',
  'Focusing on…',
  'Diving into…',
  'Settling into…',
  'Making space for…',
  'Spending time with…',
  'Giving attention to…',
  'Staying with…',
  'Unpacking…',
  'Thinking through…',
  'Shaping…',
  'Drafting…',
  'Reading through…',
  'Piecing together…',
  'Untangling…',
  'Exploring…',
  'Refining…',
  'Sketching out…',
  'Chipping away at…',
  'One thing for now…',
  'This hour is for…',
  'Here to finish…',
  'Sitting down with…',
  'Slow progress on…',
  'Putting words to…',
  'Tending to…',
  'Building…',
  'Mapping out…',
  'Stepping into…',
  'Holding focus on…',
]);

const BAG_KEY = 'undertone.intentionPromptBag';
const LAST_KEY = 'undertone.intentionPromptLast';
const TEXT_KEY = 'undertone.intentionText';

export function pickNextIntentionPrompt(bag, lastIndex, random = Math.random) {
  const indices = Array.isArray(bag) ? bag : [];
  let nextBag = [...new Set(indices)].filter((index) =>
    Number.isInteger(index) && index >= 0 && index < INTENTION_PROMPTS.length && index !== lastIndex);
  if (nextBag.length === 0) {
    nextBag = INTENTION_PROMPTS.map((_, index) => index);
    for (let index = nextBag.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      [nextBag[index], nextBag[other]] = [nextBag[other], nextBag[index]];
    }
    if (nextBag[0] === lastIndex) [nextBag[0], nextBag[1]] = [nextBag[1], nextBag[0]];
  }
  const [index, ...remaining] = nextBag;
  return {index, bag: remaining};
}

export function installIntention({bar, input, clear, announce}) {
  let storage = null;
  try {
    storage = globalThis.sessionStorage ?? null;
  } catch {
    // The field remains usable without storage.
  }
  input.value = readPreference(TEXT_KEY, '', storage).slice(0, input.maxLength);

  let bag = readJSONPreference(BAG_KEY, []);
  let index = readJSONPreference(LAST_KEY, null);
  let rotateAfterBlur = false;
  let hadText = Boolean(input.value);

  function rotate() {
    bag = readJSONPreference(BAG_KEY, bag);
    index = readJSONPreference(LAST_KEY, index);
    ({bag, index} = pickNextIntentionPrompt(bag, index));
    input.placeholder = INTENTION_PROMPTS[index];
    writePreference(BAG_KEY, JSON.stringify(bag));
    writePreference(LAST_KEY, index);
  }

  function update() {
    const hasText = Boolean(input.value);
    if (hadText && !hasText) rotateAfterBlur = true;
    hadText = hasText;
    clear.hidden = !hasText;
    writePreference(TEXT_KEY, input.value, storage);
  }

  function rotateIfEmpty() {
    if (rotateAfterBlur && !input.value) rotate();
    rotateAfterBlur = false;
  }

  if (input.value) input.placeholder = INTENTION_PROMPTS[index] ?? INTENTION_PROMPTS[0];
  else rotate();
  clear.hidden = !input.value;
  input.addEventListener('input', update);
  input.addEventListener('blur', rotateIfEmpty);
  clear.addEventListener('click', () => {
    input.value = '';
    update();
    if (document.activeElement !== input) rotateIfEmpty();
    input.focus();
    announce('Session intention cleared.');
  });

  return {
    setVisible(visible) { bar.hidden = !visible; },
    focus() { input.focus(); },
  };
}
