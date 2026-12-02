const SOURCE_DESCRIPTIONS = {
  "late-night": "Warm lofi and chillhop beats",
  "study-beats": "Steady jazzy study grooves",
  "light-acoustic": "Bright beatless piano and guitar",
  "piano-nature": "Soft piano with rain and water",
  "deep-calm": "Slow ambient sound for rest",
  brown: "Warm low-frequency brown noise",
  pink: "Balanced rain-like pink noise",
  white: "Even broad-spectrum white noise",
};

const TARGETS = "[data-tooltip], [data-shortcut-key], [data-source-id]";
const OPEN_DELAY_MS = 400;
const WARM_WINDOW_MS = 300;

export function installTooltips({tooltip, shortcutsEnabled = () => true} = {}) {
  if (!tooltip) return () => {};
  const label = tooltip.querySelector("[data-tooltip-text]");
  const keycap = tooltip.querySelector("[data-tooltip-key]");
  const coarse = globalThis.matchMedia?.("(pointer: coarse)") ?? {matches: false, addEventListener() {}};
  let trigger = null;
  let pointerTrigger = null;
  let timer = null;
  let lastClosedAt = 0;

  function findTarget(element) {
    return element?.closest?.(TARGETS) ?? null;
  }

  function hide() {
    clearTimeout(timer);
    timer = null;
    if (trigger && !tooltip.hidden) {
      lastClosedAt = Date.now();
      const remaining = trigger.getAttribute("aria-describedby")?.split(/\s+/).filter((id) => id !== tooltip.id);
      if (remaining?.length) trigger.setAttribute("aria-describedby", remaining.join(" "));
      else trigger.removeAttribute("aria-describedby");
    }
    trigger = null;
    tooltip.hidden = true;
  }

  function describe(control) {
    const sourceId = control.dataset.sourceId;
    const key = control.dataset.shortcutKey || control.dataset.categoryKey || "";
    if (sourceId && Object.hasOwn(SOURCE_DESCRIPTIONS, sourceId)) {
      return [SOURCE_DESCRIPTIONS[sourceId], key];
    }
    const text = control.dataset.tooltip
      || control.getAttribute("aria-label")
      || control.textContent?.trim()
      || "";
    return [text, key];
  }

  function show(control) {
    if (coarse.matches || !control.isConnected || control.disabled || control.closest("[hidden]")) return;
    if (document.querySelector("dialog[open]")) return;
    const [text, key] = describe(control);
    const showKey = Boolean(key && shortcutsEnabled());
    if (!text && !showKey) return;

    if (label) label.textContent = text;
    if (keycap) {
      keycap.textContent = key;
      keycap.hidden = !showKey;
    }
    tooltip.hidden = false;
    const anchor = control.getBoundingClientRect();
    const size = tooltip.getBoundingClientRect();
    const left = Math.min(Math.max(8, anchor.left), globalThis.innerWidth - size.width - 8);
    const top = anchor.bottom + size.height + 6 <= globalThis.innerHeight - 8
      ? anchor.bottom + 6
      : anchor.top - size.height - 6;
    tooltip.style.insetInlineStart = `${left}px`;
    tooltip.style.insetBlockStart = `${Math.max(8, top)}px`;
    if (control.dataset.sourceId && text && tooltip.id) {
      const current = control.getAttribute("aria-describedby");
      control.setAttribute("aria-describedby", current ? `${current} ${tooltip.id}` : tooltip.id);
    }
  }

  function schedule(control) {
    if (coarse.matches || control === trigger) return;
    const warm = !tooltip.hidden || Date.now() - lastClosedAt <= WARM_WINDOW_MS;
    hide();
    trigger = control;
    if (warm) show(control);
    else timer = setTimeout(() => show(control), OPEN_DELAY_MS);
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const control = findTarget(event.target);
    if (!control) return;
    pointerTrigger = control;
    schedule(control);
  });
  document.addEventListener("pointerout", (event) => {
    if (!pointerTrigger || tooltip.contains(event.relatedTarget) || pointerTrigger.contains(event.relatedTarget)) return;
    if (findTarget(event.target) !== pointerTrigger && !tooltip.contains(event.target)) return;
    const previous = pointerTrigger;
    pointerTrigger = null;
    if (trigger === previous && !previous.matches(":focus-visible")) hide();
  });
  document.addEventListener("focusin", (event) => {
    const control = findTarget(event.target);
    if (control?.matches(":focus-visible")) schedule(control);
  });
  document.addEventListener("focusout", (event) => {
    if (trigger === event.target && pointerTrigger !== trigger) hide();
  });
  document.addEventListener("click", hide, {capture: true});
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !tooltip.hidden) {
      hide();
      event.preventDefault();
    }
  });
  globalThis.addEventListener("resize", hide);
  globalThis.addEventListener("scroll", hide, {passive: true});
  coarse.addEventListener("change", hide);
  return hide;
}
