const TARGETS = "[data-tooltip], [data-shortcut-key]";
const OPEN_DELAY_MS = 400;
const WARM_WINDOW_MS = 300;

export function installTooltips({tooltip, shortcutsEnabled = () => true} = {}) {
  if (!tooltip) return () => {};
  const label = tooltip.querySelector("[data-tooltip-text]");
  const keycap = tooltip.querySelector("[data-tooltip-key]");
  const coarse = globalThis.matchMedia?.("(pointer: coarse)") ?? {matches: false, addEventListener() {}, removeEventListener() {}};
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
    if (trigger && !tooltip.hidden) lastClosedAt = Date.now();
    trigger = null;
    tooltip.hidden = true;
  }

  function describe(control) {
    const key = control.dataset.shortcutKey || "";
    const text = control.dataset.tooltip
      || control.getAttribute("aria-label")
      || (control.dataset.view && control.querySelector("span")?.textContent?.trim())
      || control.textContent?.trim()
      || "";
    return [text, key];
  }

  function show(control) {
    if (coarse.matches || !control.isConnected || control.disabled || control.closest("[hidden]")) return;
    if (document.querySelector("dialog[open]")) return;
    const [text, key] = describe(control);
    const showKey = Boolean(key && shortcutsEnabled());
    // A navigation hint is useful only when the layout hides an active shortcut.
    if (control.dataset.view && (!showKey || control.querySelector("kbd")?.getClientRects().length)) return;
    if (!text && !showKey) return;

    if (label) label.textContent = text;
    if (keycap) {
      keycap.textContent = key;
      keycap.hidden = !showKey;
    }
    tooltip.hidden = false;
    const anchor = control.getBoundingClientRect();
    const size = tooltip.getBoundingClientRect();
    const maxLeft = globalThis.innerWidth - size.width - 8;
    const maxTop = globalThis.innerHeight - size.height - 8;
    const preferredTop = anchor.bottom + 6 <= maxTop ? anchor.bottom + 6 : anchor.top - size.height - 6;
    const top = Math.max(8, Math.min(preferredTop, maxTop));
    let left = Math.max(8, Math.min(anchor.left, maxLeft));
    const phase = control.closest(".timer-stage")?.querySelector(".timer-phase")?.getBoundingClientRect();
    if (phase && top < phase.bottom && top + size.height > phase.top
        && left < phase.right && left + size.width > phase.left) {
      if (phase.left - size.width - 8 >= 8) left = phase.left - size.width - 8;
      else if (phase.right + 8 <= maxLeft) left = phase.right + 8;
      else return hide();
    }
    tooltip.style.insetInlineStart = `${left}px`;
    tooltip.style.insetBlockStart = `${top}px`;
  }

  function schedule(control) {
    if (coarse.matches || control === trigger) return;
    const warm = !tooltip.hidden || Date.now() - lastClosedAt <= WARM_WINDOW_MS;
    hide();
    trigger = control;
    if (warm) show(control);
    else timer = setTimeout(() => show(control), OPEN_DELAY_MS);
  }

  const onPointerOver = event => {
    if (event.pointerType === "touch") return;
    const control = findTarget(event.target);
    if (!control) return;
    pointerTrigger = control;
    schedule(control);
  };
  const onPointerOut = event => {
    if (!pointerTrigger || tooltip.contains(event.relatedTarget) || pointerTrigger.contains(event.relatedTarget)) return;
    if (findTarget(event.target) !== pointerTrigger && !tooltip.contains(event.target)) return;
    const previous = pointerTrigger;
    pointerTrigger = null;
    if (trigger === previous && !previous.matches(":focus-visible")) hide();
  };
  const onFocusIn = event => {
    const control = findTarget(event.target);
    if (control?.matches(":focus-visible")) schedule(control);
  };
  const onFocusOut = event => {
    if (trigger === event.target && pointerTrigger !== trigger) hide();
  };
  const onKeydown = event => {
    if (event.key === "Escape" && !tooltip.hidden) {
      hide();
      event.preventDefault();
    }
  };

  document.addEventListener("pointerover", onPointerOver);
  document.addEventListener("pointerout", onPointerOut);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("click", hide, {capture: true});
  document.addEventListener("keydown", onKeydown);
  globalThis.addEventListener("resize", hide);
  globalThis.addEventListener("scroll", hide, {capture: true, passive: true});
  coarse.addEventListener("change", hide);

  return function dispose() {
    hide();
    pointerTrigger = null;
    document.removeEventListener?.("pointerover", onPointerOver);
    document.removeEventListener?.("pointerout", onPointerOut);
    document.removeEventListener?.("focusin", onFocusIn);
    document.removeEventListener?.("focusout", onFocusOut);
    document.removeEventListener?.("click", hide, {capture: true});
    document.removeEventListener?.("keydown", onKeydown);
    globalThis.removeEventListener?.("resize", hide);
    globalThis.removeEventListener?.("scroll", hide, {capture: true});
    coarse.removeEventListener?.("change", hide);
  };
}
