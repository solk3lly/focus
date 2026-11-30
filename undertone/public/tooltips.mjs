const CATEGORY_DESCRIPTION = {
  'late-night': 'Warm lofi & chillhop beats',
  'study-beats': 'Steady jazzy study grooves',
  'light-acoustic': 'Bright beatless piano & guitar',
  'piano-nature': 'Soft piano with rain & water',
  'deep-calm': 'Slow ambient for rest & sleep',
};

const CONTROL_KEYS = [
  ['data-audio-toggle', 'P'], ['data-mute-toggle', 'M'], ['data-clock-toggle', 'S'],
  ['data-clock-reset', 'R'], ['data-preferences-trigger', ','], ['data-shortcuts-trigger', '?'],
];
const TARGETS = [...CONTROL_KEYS.map(([attribute]) => `[${attribute}]`), '[data-category]'].join(', ');

export function installTooltips({tooltip, shortcutsEnabled}) {
  const label = tooltip.querySelector('[data-tooltip-text]');
  const keycap = tooltip.querySelector('[data-tooltip-key]');
  const coarse = matchMedia('(pointer: coarse)');
  let trigger;
  let pointerTrigger;
  let timer;

  function target(element) {
    return element?.closest?.(TARGETS);
  }

  function hide() {
    clearTimeout(timer);
    if (trigger && !tooltip.hidden) {
      const remaining = trigger.getAttribute('aria-describedby')?.split(/\s+/).filter((id) => id !== tooltip.id);
      if (remaining?.length) trigger.setAttribute('aria-describedby', remaining.join(' '));
      else trigger.removeAttribute('aria-describedby');
    }
    trigger = null;
    tooltip.hidden = true;
  }

  function description(control) {
    const {category, categoryKey} = control.dataset;
    if (category) return [Object.hasOwn(CATEGORY_DESCRIPTION, category) ? CATEGORY_DESCRIPTION[category] : '', categoryKey];
    const key = CONTROL_KEYS.find(([attribute]) => control.hasAttribute(attribute))?.[1];
    return [control.getAttribute('aria-label') ?? control.querySelector('span')?.textContent ?? control.textContent.trim(), key];
  }

  function show(control) {
    if (coarse.matches || !control.isConnected || control.disabled || control.closest('[hidden]')) return;
    if (document.querySelector('dialog[open]')) return;
    const [text, key] = description(control);
    const showKey = key && shortcutsEnabled();
    if (!text && !showKey) return;

    label.textContent = text;
    keycap.textContent = key ?? '';
    keycap.hidden = !showKey;
    tooltip.hidden = false;
    const anchor = control.getBoundingClientRect();
    const size = tooltip.getBoundingClientRect();
    const left = Math.min(Math.max(8, anchor.left), innerWidth - size.width - 8);
    const top = anchor.bottom + size.height <= innerHeight - 8 ? anchor.bottom : anchor.top - size.height;
    tooltip.style.insetInlineStart = `${left}px`;
    tooltip.style.insetBlockStart = `${Math.max(8, top)}px`;
    if (control.dataset.category && text) {
      const current = control.getAttribute('aria-describedby');
      control.setAttribute('aria-describedby', current ? `${current} ${tooltip.id}` : tooltip.id);
    }
  }

  function schedule(control) {
    if (coarse.matches || control === trigger) return;
    hide();
    trigger = control;
    timer = setTimeout(() => show(control), 450);
  }

  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const control = target(event.target);
    if (!control) return;
    pointerTrigger = control;
    schedule(control);
  });
  document.addEventListener('pointerout', (event) => {
    if (!pointerTrigger || tooltip.contains(event.relatedTarget) || pointerTrigger.contains(event.relatedTarget)) return;
    if (target(event.target) !== pointerTrigger && !tooltip.contains(event.target)) return;
    const previous = pointerTrigger;
    pointerTrigger = null;
    if (trigger === previous && !previous.matches(':focus-visible')) hide();
  });
  document.addEventListener('focusin', (event) => {
    const control = target(event.target);
    if (control?.matches(':focus-visible')) schedule(control);
  });
  document.addEventListener('focusout', (event) => {
    if (trigger === event.target && pointerTrigger !== trigger) hide();
  });
  document.addEventListener('click', hide, {capture: true});
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !tooltip.hidden) {
      hide();
      event.preventDefault();
    }
  });
  window.addEventListener('resize', hide);
  window.addEventListener('scroll', hide, {passive: true});
  coarse.addEventListener('change', hide);
  return hide;
}
