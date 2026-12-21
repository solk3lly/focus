const sharedPrefix = import.meta.url.includes("/src-tauri/ui/") ? "../../src/shared/" : "./shared/";
const {normalizeSettingsLocale, tSettings} = await import(sharedPrefix + "settings-locales.mjs");

const t = (id, en) => document.documentElement.lang.startsWith("id") ? id : en;

export const releaseNotes = {
  "0.2.1": () => [
    t("Buka beberapa catatan dalam tab, atur widget Beranda, dan gunakan Quick Open untuk menemukan file.", "Open notes in tabs, arrange Home widgets and find files with Quick Open."),
    t("Baca PDF, EPUB, dokumen Office, dan lembar kerja secara luring di Dot & Dash.", "Read PDFs, EPUBs, Office documents and spreadsheets offline in Dot & Dash."),
    t("Draf, sesi tab, dan posisi baca EPUB kini terpisah per akun dan folder. Draf dan sesi lama tanpa informasi akun tetap tersimpan dan tidak diimpor otomatis.", "Drafts, tab sessions and EPUB positions are now separate for each account and folder. Older drafts and sessions without account information stay on disk and are not imported automatically."),
    t("Memperbaiki penamaan catatan otomatis, pemulihan tab duplikat, urutan file, dan pencarian berkas takarir video.", "Fixed automatic note naming, duplicate tabs on restore, file sorting and video subtitle detection.")
  ],
  "0.2.0": () => [
    t("Buka folder Markdown di Dot & Dash. Cari catatan berdasarkan isi atau tag, lihat pratinjau rumus, dan ekspor ke PDF.", "Open a Markdown folder in Dot & Dash. Search by text or tag, preview equations and export to PDF."),
    t("Pasangkan folder dengan akun belajar untuk menyimpan kutipan Reader dan menelusuri catatan dari sesi Focus atau Daily Notes.", "Pair a folder with your study account to save Reader passages and find related notes from Focus sessions or Daily Notes."),
    t("Gunakan Quick Capture dari tray. Catatan lokal dan Pengaturan tetap tersedia saat PostgreSQL tidak aktif.", "Use Quick Capture from the tray. Local notes and Settings stay available when PostgreSQL is offline."),
    t("Memperbaiki kontras bilah samping, tombol saat diarahkan, pratinjau warna, Theme Studio, dan token gaya kustom di Pengaturan Tampilan dan Tema untuk seluruh paket tema.", "Fixed sidebar contrast, button hover states, colour previews, Theme Studio validation, and custom style token precedence in Appearance and Themes across all theme packs.")
  ],
  "0.1.9": () => [
    t("Satu sistem Pengaturan terpadu untuk Focus, Odd Subject, dan Desktop dengan navigasi bilah samping berikon, 12 kategori jelas tanpa singkatan, draf pratinjau langsung, urungkan, konfirmasi batal, dan lokalisasi 6 bahasa.", "One unified Settings system across Focus, Odd Subject, and Desktop with icon sidebar navigation, 12 clear categories without abbreviations, live preview drafts, undo, discard confirmation, and full 6-language copy."),
    t("Setiap pengaturan kompleks kini memakai kontrol visual manusiawi (galeri tema, studio warna, chip hari istirahat, perekam tombol pintasan, pemilih waktu jam tenang, urutan kartu dan menu, pemilih zona waktu) serta seluruh fitur terhubung nyata end-to-end.", "Every complex setting now uses dedicated visual controls (theme gallery, colour studio, rest-day chips, shortcut key recorder, quiet-hours time pickers, card and navigation reorderers, searchable time zone picker) wired end-to-end."),
    t("Memperbaiki sinkronisasi preset kustom, catatan sesi langsung, notifikasi jam tenang dan lembur di web maupun desktop, tampilan kalender mingguan, tema Odd Subject terpisah, serta membersihkan seluruh pengaturan palsu dan kode mati.", "Fixed custom timer preset persistence, live session notes, web and desktop quiet-hours and overtime notifications, weekly calendar sync, separate Odd Subject themes, and removed all unimplemented settings and dead code.")
  ],
  "0.1.8": () => [
    t("Preferensi tampilan, Timer, Statistik, Kalender, pintasan, dan batas awal hari belajar kini diterapkan secara konsisten di seluruh aplikasi.", "Appearance, Timer, Stats, Calendar, shortcut, and study day-start preferences now apply consistently across the app."),
    t("Perbaikan pemulihan cadangan lama, penanganan pergantian waktu musim panas (DST) di SQL, kuota pembekuan streak, batas sorotan bacaan, dan perlindungan cadangan manual.", "Fixed legacy backup restores, SQL daylight-saving boundary splits, streak-freeze quotas, reading highlight limits, and manual backup pruning protection."),
    t("Kode CSS/JS lama yang tidak terpakai telah dibersihkan, serta pengujian regresi sinkronisasi klien diperketat.", "Removed unused legacy CSS/JS files and added focused client-state sync regression tests.")
  ],
  "0.1.7": () => [
    t("Pantau unduhan di Pengaturan. Persentase muncul jika ukuran berkas diketahui.", "Track downloads in Settings. You’ll see a percentage when the file size is known."),
    t("Indikator berputar saat Focus memeriksa tanda tangan, memasang pembaruan, dan memulai ulang. Animasi mengikuti pengaturan gerakan sistem.", "A ring shows when Focus is verifying, installing or restarting. It stays still if you prefer reduced motion."),
    t("Jika pembaruan sudah terpasang di luar aplikasi, tombol Mulai ulang sekarang muncul setelah Focus memverifikasi berkas tersebut.", "If the latest update was installed outside the app, Restart now appears once Focus verifies the file.")
  ],
  "0.1.6": () => [
    t("Tombol timer tetap terlihat di jendela pendek. Petunjuk pintasan tidak lagi menutupi status jeda.", "Timer controls fit shorter windows, and shortcut hints leave the pause status visible."),
    t("Tampilan Kalender, Statistik, Progres, dan Pengaturan lebih rapi di jendela sempit.", "Calendar tasks, Stats charts, Progress filters and Settings now fit narrow windows more comfortably."),
    t("Mengganti mata pelajaran saat mencoba menyimpan ulang sesi kini mempertahankan semua interval belajar. Statistik juga menghitung sesi yang melintasi batas hari belajar dengan lebih akurat.", "Changing the subject on a pending session now preserves its study intervals. Stats also counts sessions spanning study days more accurately.")
  ],
  "0.1.5": () => [
    t("Semua pengaturan kini dikelompokkan dengan rapi di Focus dan Odd Subject.", "All settings are now clearly categorized across Focus and Odd Subject."),
    t("Focus menambahkan pengaturan bahasa, jeda otomatis, pintasan papan ketik, warna aksen di Odd Subject, serta bagian Data dan Akun yang terpisah.", "Focus now includes language, auto-break, keyboard shortcuts, Focus accent color in Odd Subject, and dedicated Data and Account sections."),
    t("Memperbaiki sinkronisasi preferensi lintas jendela, penyimpanan parsial agar tidak menimpa perubahan lain, dan pesan error saat pembaruan atau notifikasi gagal.", "Fixed cross-window preference sync, partial preference saves, and error handling for failed updates and notifications.")
  ],
  "0.1.4": () => [
    t("Jeda dan lanjutkan timer dari kedua ruang belajar. Pilih tampilan ringkas atau layar penuh di Focus.", "Pause and resume from either workspace. Switch to Compact or Fullscreen in Focus."),
    t("Cari topik di Odd Subject, jadwalkan ulasan di Penguasaan, dan lihat riwayat sesi di halaman topik.", "Find topics in Odd Subject, schedule reviews in Mastery and see study history on each topic."),
    t("Atur pesan notifikasi dan opsi buka saat masuk di Pengaturan.", "Customise notifications and launch at login in Settings."),
    t("Setelah masuk sekali di versi ini, Focus dan Odd Subject mengingat akun Anda saat aplikasi dibuka kembali atau diperbarui.", "Sign in once on this version to stay signed in across restarts and updates in Focus and Odd Subject."),
    t("Pilih Keluar untuk menghapus sesi desktop di perangkat ini.", "Choose Sign out to remove the desktop session on this device.")
  ],
  "0.1.3": () => [
    t("Mulai ulang aplikasi dari Pengaturan di Focus atau Odd Subject. Setelah memasang pembaruan, pilih Mulai ulang sekarang.", "Restart the app from Settings in Focus or Odd Subject. After installing an update, choose Restart now."),
    t("Selesaikan sesi belajar sebelum memulai ulang. Anda perlu masuk kembali setelahnya.", "Finish your study session before restarting. You’ll need to sign in again.")
  ],
  "0.1.2": () => [
    t("GitHub Actions kini membuat, menandatangani, dan menerbitkan pembaruan Focus dan Odd Subject.", "GitHub Actions now builds, signs and publishes updates for Focus and Odd Subject."),
    t("Focus memeriksa pembaruan saat dibuka. Anda juga bisa memeriksanya di Pengaturan.", "Focus checks for updates at startup. You can also check in Settings.")
  ],
  "0.1.1": () => [
    t("Focus memeriksa GitHub Releases saat dibuka dan mengunduh pembaruan di latar belakang.", "Focus checks GitHub Releases at startup and downloads updates in the background."),
    t("Buka Pengaturan untuk melihat versi yang terverifikasi dan memasangnya saat Anda siap.", "Open Settings to review the verified version and install it when you’re ready."),
    t("Setelah pemasangan, pilih Quit Focus di tray lalu buka kembali Focus Desktop.", "After installing, choose Quit Focus in the tray and reopen Focus Desktop.")
  ],
  "0.1.0": () => [
    t("Focus dan Odd Subject kini berbagi satu aplikasi desktop.", "Focus and Odd Subject now share one desktop app."),
    t("Tutup jendela untuk belajar di latar belakang. Buka kembali dari tray.", "Close the window to keep studying in the background. Reopen Focus from the tray."),
    t("Atur pintasan global dan periksa pembaruan di Pengaturan.", "Manage global shortcuts and check for updates in Settings.")
  ],
};

function activeLocale(el) {
  return normalizeSettingsLocale(el?.getAttribute?.("data-locale") || document.documentElement?.lang || "en-GB");
}

export async function whatsNew(invoke, first = false) {
  const {version} = await invoke("update_status");
  if (document.querySelector(".desktop-news")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "desktop-news";
  dialog.setAttribute("aria-labelledby", "desktop-version");
  dialog.innerHTML = '<small>FOCUS DESKTOP</small><h2 id="desktop-version"></h2><ul></ul><button type="button"></button>';
  dialog.querySelector("h2").textContent = t("Yang baru", "What's New") + " · " + version;
  for (const text of releaseNotes[version]()) {
    const item = document.createElement("li");
    item.textContent = text;
    dialog.querySelector("ul").append(item);
  }
  const close = dialog.querySelector("button");
  close.textContent = t("Lanjutkan", "Continue");
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    if (first) void fetch("/desktop/seen", {method: "POST"}).catch(() => {});
  };
  document.body.append(dialog);
  dialog.showModal();
}

function statusText(locale, {phase, next, installable}) {
  const map = {
    unconfigured: "desktopStatusUnconfigured",
    configuration: "desktopStatusConfiguration",
    offline: "desktopStatusOffline",
    checking: "desktopStatusChecking",
    current: "desktopStatusCurrent",
    downloading: "desktopStatusDownloading",
    verifying: "desktopStatusVerifying",
    changed: "desktopStatusChanged",
    ready: installable ? "desktopStatusReady" : "desktopStatusReadyUninstalled",
    installing: "desktopStatusInstalling",
    installed: "desktopStatusInstalled",
    restarting: "desktopStatusRestarting",
    incompatible: "desktopStatusIncompatible",
    missing: "desktopStatusMissing",
    failed: "desktopStatusFailed",
    rejected: "desktopStatusRejected",
  };
  const key = map[phase];
  return key ? tSettings(locale, key, {version: next ?? ""}) : "";
}

const activePhases = ["checking", "downloading", "verifying", "installing", "restarting"];

function renderProgress(locale, panel, output, count, bar, state, message) {
  const {phase, bytes = 0, total} = state;
  panel.dataset.phase = phase;
  panel.hidden = !message;
  if (output.textContent !== message) output.textContent = message;
  bar.hidden = count.hidden = phase !== "downloading";
  if (bar.hidden) {
    count.textContent = "";
    return;
  }
  bar.setAttribute("aria-label", tSettings(locale, "desktopDownloadProgress"));
  const mb = n => (n / 1e6).toFixed(1);
  if (total > 0 && bytes <= total) {
    bar.max = total;
    bar.value = bytes;
    count.textContent = `${Math.floor(bytes * 100 / total)}% · ${mb(bytes)} / ${mb(total)} megabytes`;
  } else {
    bar.removeAttribute("value");
    count.textContent = `${mb(bytes)} megabytes`;
  }
}

// Keep the short action label readable even on a fast local install.
function showActionBriefly() {
  if (document.hidden || !globalThis.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) return;
  return new Promise(resolve => setTimeout(resolve, 550));
}

function restartMessage(locale, reason) {
  const key = {
    timer: "desktopRestartBlockedTimer",
    saving: "desktopRestartBlockedSaving",
    busy: "desktopRestartBlockedBusy",
    changed: "desktopRestartBlockedChanged",
  }[reason] || "desktopRestartFailed";
  return tSettings(locale, key);
}

export function registerSettings(invoke, restartBlock = () => null) {
  customElements.define("focus-desktop-settings", class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `
        <div class="settings-item settings-item--row" data-desktop-autostart>
          <div class="settings-item__copy">
            <span class="settings-item__label" data-label="autostart"></span>
            <p class="settings-item__desc" data-desc="autostart"></p>
          </div>
          <label class="settings-switch">
            <input type="checkbox" class="settings-switch__input" data-control="launch-at-login" disabled>
            <span class="settings-switch__track" aria-hidden="true"></span>
          </label>
          <output class="settings-inline-status" data-autostart-status role="status"></output>
        </div>
        <h4 data-heading="updates"></h4>
        <strong></strong>
        <div class="desktop-update" hidden>
          <output role="status" aria-atomic="true"></output>
          <span class="download-count" aria-hidden="true" hidden></span>
          <progress hidden></progress>
        </div>
        <div>
          <button type="button"></button><button type="button"></button>
          <button type="button" hidden class="desktop-primary"></button>
          <button type="button" hidden></button>
        </div>
        <section hidden>
          <p role="status"></p>
          <div><button type="button"></button><button type="button" class="desktop-primary"></button></div>
        </section>
        <h4 data-heading="shortcuts"></h4>
        <div><button type="button"></button></div><small></small>`;
      const [check, news, install, restart, cancel, confirm, keys] = this.querySelectorAll("button");
      const loginInput = this.querySelector('[data-control="launch-at-login"]');
      const loginStatus = this.querySelector("[data-autostart-status]");
      const panel = this.querySelector(".desktop-update");
      const output = panel?.querySelector?.("output") ?? this.querySelector("output");
      const count = this.querySelector(".download-count");
      const bar = this.querySelector("progress");
      const prompt = this.querySelector("section");
      let pending = false, error = "", generation = 0, action = "";

      const loc = () => activeLocale(this);
      const display = (state, message = statusText(loc(), state)) => renderProgress(loc(), panel, output, count, bar, state, message);

      const applyCopy = () => {
        const l = loc();
        const autoLabel = this.querySelector('[data-label="autostart"]');
        const autoDesc = this.querySelector('[data-desc="autostart"]');
        if (autoLabel) autoLabel.textContent = tSettings(l, "desktopLaunchAtLogin");
        if (autoDesc) autoDesc.textContent = tSettings(l, "desktopLaunchAtLoginDescription");
        const updatesHeading = this.querySelector('[data-heading="updates"]');
        const shortcutsHeading = this.querySelector('[data-heading="shortcuts"]');
        if (updatesHeading) updatesHeading.textContent = tSettings(l, "desktopUpdatesHeading");
        if (shortcutsHeading) shortcutsHeading.textContent = tSettings(l, "desktopShortcutsHeading");
        check.textContent = tSettings(l, "desktopCheckUpdates");
        news.textContent = tSettings(l, "desktopWhatsNew");
        install.textContent = tSettings(l, "desktopInstallUpdate");
        cancel.textContent = tSettings(l, "cancel");
        confirm.textContent = tSettings(l, "desktopRestartConfirm");
        const promptP = this.querySelector("p");
        if (promptP) promptP.textContent = tSettings(l, "desktopRestartPrompt");
      };
      applyCopy();

      if (loginInput) {
        loginInput.onchange = async () => {
          const enabled = Boolean(loginInput.checked);
          loginInput.disabled = true;
          if (loginStatus) loginStatus.textContent = "";
          try {
            await invoke("launch_at_login", {enabled});
            if (loginStatus) loginStatus.textContent = tSettings(loc(), "desktopSaved");
          } catch (err) {
            loginInput.checked = !enabled;
            if (loginStatus) loginStatus.textContent = err instanceof Error ? err.message : String(err);
          } finally {
            loginInput.disabled = false;
          }
        };
        Promise.resolve(invoke("launch_at_login", {enabled: null}))
          .then(enabled => {
            if (!this.isConnected) return;
            loginInput.checked = Boolean(enabled);
            loginInput.disabled = false;
          })
          .catch(() => {
            if (loginInput) loginInput.disabled = false;
          });
      }

      const refresh = async () => {
        clearTimeout(this.timeout);
        if (!this.isConnected) return;
        const current = ++generation;
        const [reported, shortcuts] = await Promise.all([invoke("update_status"), invoke("shortcut_status")]);
        if (!this.isConnected || generation !== current) return;
        const l = loc();
        const state = action ? {...reported, phase: action} : reported;
        this.querySelector("strong").textContent = "Focus Desktop · " + state.version;
        const installed = state.phase === "installed";
        const busy = activePhases.includes(state.phase) || state.phase === "ready";
        check.disabled = busy || installed || !prompt.hidden;
        install.hidden = state.phase !== "ready" || !state.installable;
        restart.hidden = busy || (!installed && !state.installable);
        restart.disabled = pending || !prompt.hidden;
        restart.textContent = installed ? tSettings(l, "desktopRestartNow") : tSettings(l, "desktopRestartApplication");
        restart.classList.toggle("desktop-primary", installed);
        if (restart.hidden) prompt.hidden = true;
        const hint = state.timerActive && installed ? " " + restartMessage(l, "timer") : "";
        display(state, error || statusText(l, state) + hint);
        const enabled = shortcuts && shortcuts !== "unavailable";
        keys.disabled = ["pending", "stopping"].includes(shortcuts);
        keys.textContent = enabled ? tSettings(l, "desktopDisableGlobalShortcuts") : tSettings(l, "desktopEnableGlobalShortcuts");
        this.querySelector("small").textContent = ({
          "": tSettings(l, "desktopSuggestedShortcuts"),
          pending: tSettings(l, "desktopShortcutsPending"),
          stopping: "…",
          unavailable: tSettings(l, "desktopShortcutsUnavailable") + " " + ({
            "id-ID": "Pilih Quick Capture di menu tray.",
            "es-ES": "Usa Quick Capture en la bandeja del sistema.",
            "fr-FR": "Utilisez Quick Capture dans la zone de notification.",
            "ru-RU": "Выберите Quick Capture в системном трее.",
          }[l] ?? "Choose Quick Capture in the system tray."),
        })[shortcuts] ?? shortcuts;
        keys.onclick = () => run("shortcuts_enable", {enable: !enabled});
        if (this.isConnected) this.timeout = setTimeout(refresh, activePhases.includes(state.phase) ? 200 : 1200);
        return state;
      };
      this.refreshLocale = () => {
        applyCopy();
        void refresh();
      };
      const run = async (command, args) => {
        error = "";
        let failed = false;
        try {
          const request = invoke(command, args);
          if (command === "install_update") await Promise.all([request, showActionBriefly()]);
          else await request;
        } catch { failed = true; }
        if (command === "install_update") action = "";
        const state = await refresh();
        if (failed && state?.phase !== "failed") {
          error = tSettings(loc(), "desktopActionFailed");
          display({phase: "failed"}, error);
        }
      };
      check.onclick = () => run("check_updates");
      news.onclick = () => whatsNew(invoke);
      install.onclick = async () => {
        if (install.disabled) return;
        install.disabled = install.hidden = true;
        action = "installing";
        display({phase: action});
        try { await run("install_update"); }
        finally { install.disabled = false; }
        if (!restart.hidden && check.disabled) restart.focus();
      };
      restart.onclick = () => {
        error = "";
        prompt.hidden = false;
        check.disabled = restart.disabled = true;
        cancel.focus();
      };
      cancel.onclick = () => {
        prompt.hidden = true;
        restart.disabled = false;
        restart.focus();
        void refresh();
      };
      confirm.onclick = async () => {
        if (pending || prompt.hidden) return;
        pending = confirm.disabled = cancel.disabled = true;
        try {
          action = "restarting";
          prompt.hidden = restart.hidden = true;
          display({phase: action});
          await showActionBriefly();
          const reason = await restartBlock();
          if (reason) throw reason;
          if (!this.isConnected) return;
          await invoke("restart_desktop");
        } catch (reason) {
          pending = confirm.disabled = cancel.disabled = false;
          action = "";
          error = restartMessage(loc(), reason);
        }
        prompt.hidden = true;
        await refresh();
        if (!pending) restart.focus();
      };
      void refresh();
    }
    disconnectedCallback() { clearTimeout(this.timeout); }
  });
}
