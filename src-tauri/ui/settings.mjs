const t = (id, en) => document.documentElement.lang.startsWith("id") ? id : en;
export const releaseNotes = {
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

export async function whatsNew(invoke, first = false) {
  const {version} = await invoke("update_status");
  if (document.querySelector(".desktop-news")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "desktop-news";
  dialog.setAttribute("aria-labelledby","desktop-version");
  dialog.innerHTML = '<small>FOCUS DESKTOP</small><h2 id="desktop-version"></h2><ul></ul><button type="button"></button>';
  dialog.querySelector("h2").textContent = t("Yang baru","What's New") + " · " + version;
  for (const text of releaseNotes[version]()) {
    const item = document.createElement("li");
    item.textContent = text;
    dialog.querySelector("ul").append(item);
  }
  const close = dialog.querySelector("button");
  close.textContent = t("Lanjutkan","Continue");
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    if (first) void fetch("/desktop/seen", {method:"POST"}).catch(() => {});
  };
  document.body.append(dialog);
  dialog.showModal();
}

function statusText({phase,next,installable}) {
  return ({
    unconfigured:t("Kunci publik pembaruan belum dikonfigurasi.", "The update public key has not been configured."),
    configuration:t("Konfigurasi pembaruan tidak valid.", "Invalid update configuration."),
    offline:t("Rilis belum tersedia atau koneksi gagal.", "Release unavailable or connection failed."),
    checking:t("Memeriksa pembaruan…","Checking for updates…"),
    current:t("Versi terbaru sudah digunakan.", "Focus is up to date."),
    downloading:t("Mengunduh…", "Downloading…"),
    verifying:t("Memeriksa tanda tangan…", "Verifying signature…"),
    changed:t("Berkas Focus berubah dan tidak cocok dengan pembaruan terverifikasi. Periksa kembali sebelum memulai ulang.", "The installed file changed and could not be verified. Check for updates again before restarting."),
    ready:t("Tanda tangan terverifikasi untuk ", "Signature verified for ") + next + (installable ? "" : t(". Jalankan Focus yang terpasang untuk memperbarui.", ". Open your installed copy of Focus to update.")),
    installing:t("Memperbarui Focus…","Updating Focus…"),
    installed:t(`Versi ${next} sudah terpasang. Mulai ulang untuk menggunakannya.`, `Version ${next} is installed. Restart to use it.`),
    restarting:t("Memulai ulang Focus…", "Restarting Focus…"),
    incompatible:t("Rilis ini tidak mendukung instalasi Linux Anda.", "This release is incompatible with your Linux installation."),
    missing:t("Belum ada rilis publik. Coba lagi nanti.", "No public release is available yet. Try again later."),
    failed:t("Pemasangan gagal. Versi lama tetap tersedia.", "Installation failed. Your previous version is still available."),
    rejected:t("Unduhan atau verifikasi gagal. Versi saat ini tetap digunakan.","Download or verification failed. Your current version is unchanged.")
  })[phase] || "";
}

const activePhases = ["checking","downloading","verifying","installing","restarting"];

function renderProgress(panel, output, count, bar, state, message) {
  const {phase, bytes = 0, total} = state;
  panel.dataset.phase = phase;
  panel.hidden = !message;
  if (output.textContent !== message) output.textContent = message;
  bar.hidden = count.hidden = phase !== "downloading";
  if (bar.hidden) {
    count.textContent = "";
    return;
  }
  bar.setAttribute("aria-label", t("Unduhan pembaruan", "Update download"));
  const mb = n => (n / 1e6).toFixed(1);
  if (total > 0 && bytes <= total) {
    bar.max = total;
    bar.value = bytes;
    count.textContent = `${Math.floor(bytes * 100 / total)}% · ${mb(bytes)} / ${mb(total)} MB`;
  } else {
    bar.removeAttribute("value");
    count.textContent = `${mb(bytes)} MB`;
  }
}

// Keep the short action label readable even on a fast local install.
function showActionBriefly() {
  if (document.hidden || !globalThis.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) return;
  return new Promise(resolve => setTimeout(resolve, 550));
}

function restartMessage(reason) {
  return ({
    timer:t("Selesaikan sesi atau jeda di Focus sebelum memulai ulang.", "Finish your session or break in Focus before restarting."),
    saving:t("Masih ada perubahan yang belum tersimpan. Periksa penyimpanan lalu coba lagi.", "Some changes are still unsaved. Check that they’re saved and try again."),
    busy:t("Tunggu hingga pembaruan selesai.", "Wait for the update to finish."),
    changed:t("Berkas pembaruan gagal diverifikasi ulang. Aplikasi tetap terbuka.", "The installed update failed verification. The app will stay open.")
  })[reason] || t("Aplikasi gagal dimulai ulang. Coba lagi.", "Could not restart the app. Try again.");
}

export function registerSettings(invoke, restartBlock = () => null) {
  customElements.define("focus-desktop-settings", class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = `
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
      const [check,news,install,restart,cancel,confirm,keys] = this.querySelectorAll("button");
      const output = this.querySelector("output");
      const panel = this.querySelector(".desktop-update");
      const count = this.querySelector(".download-count");
      const bar = this.querySelector("progress");
      const display = (state, message = statusText(state)) => renderProgress(panel, output, count, bar, state, message);
      const prompt = this.querySelector("section");
      let pending = false, error = "", generation = 0, action = "";
      const applyCopy = () => {
        const updatesHeading = this.querySelector('[data-heading="updates"]');
        const shortcutsHeading = this.querySelector('[data-heading="shortcuts"]');
        if (updatesHeading) updatesHeading.textContent = t("Versi & pembaruan","Version & updates");
        if (shortcutsHeading) shortcutsHeading.textContent = t("Pintasan global","Global shortcuts");
        check.textContent = t("Periksa pembaruan","Check for Updates");
        news.textContent = t("Yang baru","What's New");
        install.textContent = t("Pasang pembaruan","Install update");
        cancel.textContent = t("Batal","Cancel");
        confirm.textContent = t("Mulai ulang","Restart");
        this.querySelector("p").textContent = t(
          "Simpan perubahan sebelum melanjutkan. Anda akan tetap masuk setelah aplikasi dimulai ulang.",
          "Save your changes first. You’ll stay signed in after restarting."
        );
      };
      applyCopy();
      const refresh = async () => {
        clearTimeout(this.timeout);
        if (!this.isConnected) return;
        const current = ++generation;
        const [reported, shortcuts] = await Promise.all([invoke("update_status"),invoke("shortcut_status")]);
        if (!this.isConnected || generation !== current) return;
        const state = action ? {...reported,phase:action} : reported;
        this.querySelector("strong").textContent = "Focus Desktop · " + state.version;
        const installed = state.phase === "installed";
        const busy = activePhases.includes(state.phase) || state.phase === "ready";
        check.disabled = busy || installed || !prompt.hidden;
        install.hidden = state.phase !== "ready" || !state.installable;
        restart.hidden = busy || (!installed && !state.installable);
        restart.disabled = pending || !prompt.hidden;
        restart.textContent = installed ? t("Mulai ulang sekarang","Restart now") : t("Mulai ulang aplikasi","Restart app");
        restart.classList.toggle("desktop-primary", installed);
        if (restart.hidden) prompt.hidden = true;
        const hint = state.timerActive && installed ? " " + restartMessage("timer") : "";
        display(state, error || statusText(state) + hint);
        const enabled = shortcuts && shortcuts !== "unavailable";
        keys.disabled = ["pending","stopping"].includes(shortcuts);
        keys.textContent = enabled ? t("Nonaktifkan pintasan global","Disable global shortcuts") : t("Aktifkan pintasan global","Enable global shortcuts");
        this.querySelector("small").textContent = ({
          "":t("Pintasan yang disarankan", "Suggested shortcuts") + " · Ctrl+Alt+F / Ctrl+Alt+S",
          pending:t("Menunggu izin desktop…","Waiting for desktop permission…"),
          stopping:"…", unavailable:t("Portal pintasan tidak tersedia atau izin ditolak.", "Shortcut portal unavailable or permission denied.")
        })[shortcuts] ?? shortcuts;
        keys.onclick = () => run("shortcuts_enable", {enable:!enabled});
        if (this.isConnected) this.timeout = setTimeout(refresh, activePhases.includes(state.phase) ? 200 : 1200);
        return state;
      };
      this.refreshLocale = () => {
        applyCopy();
        void refresh();
      };
      const run = async (command,args) => {
        error = "";
        let failed = false;
        try {
          const request = invoke(command,args);
          if (command === "install_update") await Promise.all([request, showActionBriefly()]);
          else await request;
        }
        catch { failed = true; }
        if (command === "install_update") action = "";
        const state = await refresh();
        if (failed && state?.phase !== "failed") {
          error = t("Operasi gagal.", "Action failed.");
          display({phase:"failed"},error);
        }
      };
      check.onclick = () => run("check_updates");
      news.onclick = () => whatsNew(invoke);
      install.onclick = async () => {
        if (install.disabled) return;
        install.disabled = install.hidden = true;
        action = "installing";
        display({phase:action});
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
          display({phase:action});
          await showActionBriefly();
          const reason = await restartBlock();
          if (reason) throw reason;
          if (!this.isConnected) return;
          await invoke("restart_desktop");
        } catch (reason) {
          pending = confirm.disabled = cancel.disabled = false;
          action = "";
          error = restartMessage(reason);
        }
        prompt.hidden = true;
        await refresh();
        if (!pending) restart.focus();
      };
      void refresh();
    }
    disconnectedCallback() {clearTimeout(this.timeout);}
  });
}
