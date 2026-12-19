const RADIO_OPTIONS = '[role="radio"]:not([hidden]):not(:disabled)';

export function setRadioSelection(group, selectedOption) {
  for (const option of group.querySelectorAll(RADIO_OPTIONS)) {
    const selected = option === selectedOption;
    option.tabIndex = selected ? 0 : -1;
    option.setAttribute("aria-checked", String(selected));
  }
}

export function installRadioGroup(group, select) {
  group.addEventListener("click", (event) => {
    const option = event.target.closest?.(RADIO_OPTIONS);
    if (option && group.contains(option)) select(option);
  });
  group.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const options = [...group.querySelectorAll(RADIO_OPTIONS)];
    const index = options.indexOf(event.target);
    if (index === -1) return;
    const next = (index + 1) % options.length;
    const previous = (index - 1 + options.length) % options.length;
    const targets = {
      ArrowRight: next,
      ArrowDown: next,
      ArrowLeft: previous,
      ArrowUp: previous,
      Home: 0,
      End: options.length - 1,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    const option = options[targets[event.key]];
    select(option);
    option.focus();
  });
}
