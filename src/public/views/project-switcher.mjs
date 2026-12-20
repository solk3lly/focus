import {NOTES_HOME, FOCUS_HOME, ODD_HOME} from "../core/project-routes.mjs";

const copy = {
  en: ["Switch project", "Make time for learning.", "A library for everything you want to learn."],
  id: ["Ganti proyek", "Luangkan waktu untuk belajar.", "Perpustakaan untuk semua yang ingin Anda pelajari."],
  es: ["Cambiar de proyecto", "Dedica tiempo a aprender.", "Una biblioteca para todo lo que quieras aprender."],
  fr: ["Changer de projet", "Prenez le temps d’apprendre.", "Une bibliothèque pour tout ce que vous souhaitez apprendre."],
  ru: ["Сменить проект", "Найдите время для учёбы.", "Библиотека для всего, чему вы хотите научиться."],
};

export function productLanguage() {
  const fromState = globalThis.focusClientState?.locale;
  const fromDoc = typeof document !== "undefined" ? document.documentElement?.lang : "";
  const value = fromState || fromDoc || navigator.language || "en";
  const lang = String(value).split("-")[0].toLowerCase();
  return Object.hasOwn(copy, lang) ? lang : "en";
}
export const description = odd => copy[productLanguage()][odd ? 2 : 1];

const projects = [
  {id: "focus", name: "Focus", href: FOCUS_HOME},
  {id: "odd-subject", name: "Odd Subject", href: ODD_HOME},
];

if (globalThis.__TAURI__) projects.push({id:"dot-dash",name:"Dot & Dash",href:NOTES_HOME});
const notesCopy = {en:"Write in local Markdown files.",id:"Tulis catatan Markdown di perangkat.",fr:"Écrire en Markdown localement.",es:"Escribe en Markdown local.",ru:"Локальные заметки Markdown."};

const marks = {
  "dot-dash": {paper:"#244bca", ink:"#fff", drawing:'<circle cx="24" cy="50" r="12"/><rect x="45" y="38" width="46" height="24" rx="12"/>'},
  "focus": {
    paper: "#204782", ink: "#f4f3da",
    drawing: `<g transform="translate(16 0) skewX(-18)">
      <rect x="13" y="35" width="20" height="52" rx="10"/>
      <rect x="40" y="12" width="20" height="75" rx="10"/>
      <rect x="67" y="23" width="20" height="46" rx="10"/>
    </g>`,
  },
  "odd-subject": {
    paper: "#f6d84f", ink: "#283525",
    drawing: `<g transform="rotate(-18 50 50)">
      <path d="M7 47A43 43 0 0 1 88 31L95 47H66Q46 6 7 47ZM93 53A43 43 0 0 1 12 69L5 53H34Q54 94 93 53Z" fill-rule="evenodd"/>
    </g>`,
  },
};

export function projectMark(id) {
  const {paper, ink, drawing} = marks[id];
  return `<svg xmlns="http://www.w3.org/2000/svg" class="brand-mark" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="${paper}"/>
    <g fill="${ink}" transform="translate(2 2) scale(.28)">${drawing}</g>
  </svg>`;
}

class ProjectSwitcher extends HTMLElement {
  static get observedAttributes() {
    return ["sign-in", "project"];
  }
  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue && this.isConnected) this.connectedCallback();
  }
  connectedCallback() {
    this.tracking?.abort();
    const active = projects.find(project => project.id === this.getAttribute("project")) ?? projects[0];
    const lang = productLanguage();
    this.lang = lang;
    const [label, ...descriptions] = copy[lang];
    const auth = this.hasAttribute("sign-in");
    this.innerHTML = `
      <button type="button" class="project-trigger" aria-label="${active.name} · ${label}">
        ${projectMark(active.id)}<span class="project-name">${active.name}</span>
        <svg class="project-arrow" aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
          <path d="m3.5 6 4.5 4.5L12.5 6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="project-options" popover="auto" role="group" aria-label="${label}">
        ${projects.map((project, index) => `
          <a href="${auth && project.id !== "dot-dash" ? "/auth?next=" + encodeURIComponent(project.href) : project.href}" ${project === active ? 'aria-current="true"' : ""}>
            ${projectMark(project.id)}
            <span>${project.name}<small>${descriptions[index] ?? notesCopy[lang]}</small></span>
            ${project === active ? '<svg width="19" height="19" aria-hidden="true"><path d="m3 10 4 4 9-10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ""}
          </a>`).join("")}
      </div>`;


    const trigger = this.querySelector("button");
    const options = this.querySelector("[popover]");
    const links = [...options.querySelectorAll("a")];
    trigger.popoverTargetElement = options;

    const place = () => {
      const {left, bottom, width} = trigger.getBoundingClientRect();
      if (!width || bottom < 0) return options.hidePopover();
      options.style.left = Math.max(8, Math.min(left, document.documentElement.clientWidth - options.offsetWidth - 8)) + "px";
      options.style.top = Math.max(8, Math.min(bottom + 6, window.innerHeight - options.offsetHeight - 8)) + "px";
    };
    options.addEventListener("toggle", () => {
      this.tracking?.abort();
      if (!options.matches(":popover-open")) return;
      place();
      this.tracking = new AbortController();
      const {signal} = this.tracking;
      window.addEventListener("resize", place, {signal});
      window.addEventListener("scroll", place, {signal, capture: true});
    });
    options.addEventListener("click", event => {
      if (event.target.closest("[aria-current]")) {
        event.preventDefault();
        trigger.focus();
      }
      options.hidePopover();
    });
    this.onkeydown = event => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      options.showPopover();
      const index = links.indexOf(document.activeElement);
      const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? links.length - 1 : index - 1;
      links[next % links.length].focus();
    };
    this.onfocusout = event => {
      if (event.relatedTarget && !this.contains(event.relatedTarget)) options.hidePopover();
    };
  }

  disconnectedCallback() {
    this.tracking?.abort();
  }
}

customElements.define("project-switcher", ProjectSwitcher);
