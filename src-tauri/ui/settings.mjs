const t = (id, en) => document.documentElement.lang.startsWith("id") ? id : en;
export const releaseNotes = {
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

function statusText({phase,bytes,next,installable}) {
  return ({
    unconfigured:t("Kunci publik pembaruan belum dikonfigurasi.", "The update public key has not been configured."),
    configuration:t("Konfigurasi pembaruan tidak valid.", "Invalid update configuration."),
    offline:t("Rilis belum tersedia atau koneksi gagal.", "Release unavailable or connection failed."),
    checking:t("Memeriksa pembaruan…","Checking for updates…"),
    current:t("Versi terbaru sudah digunakan.", "Focus is up to date."),
    downloading:t("Mengunduh… ", "Downloading… ") + (bytes/1048576).toFixed(1) + " MB",
    ready:t("Tanda tangan terverifikasi untuk ", "Signature verified for ") + next + (installable ? "" : t(". Jalankan Focus yang terpasang untuk memperbarui.", ". Open your installed copy of Focus to update.")),
    installing:t("Memasang…","Installing…"),
    installed:t(`Versi ${next} sudah terpasang. Mulai ulang untuk menggunakannya.`, `Version ${next} is installed. Restart to use it.`),
    restarting:t("Memulai ulang…", "Restarting…"),
    incompatible:t("Rilis ini tidak mendukung instalasi Linux Anda.", "This release is incompatible with your Linux installation."),
    missing:t("Belum ada rilis publik. Coba lagi nanti.", "No public release is available yet. Try again later."),
    failed:t("Pemasangan gagal. Versi lama tetap tersedia.", "Installation failed. Your previous version is still available."),
    rejected:t("Unduhan atau verifikasi gagal. Versi saat ini tetap digunakan.","Download or verification failed. Your current version is unchanged.")
  })[phase] || "";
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
        <div>
          <button type="button"></button><button type="button"></button>
          <button type="button" hidden class="desktop-primary"></button>
          <button type="button" hidden></button>
        </div>
        <output role="status"></output>
        <section hidden>
          <p role="status"></p>
          <div><button type="button"></button><button type="button" class="desktop-primary"></button></div>
        </section>
        <h4 data-heading="shortcuts"></h4>
        <div><button type="button"></button></div><small></small>`;
      const [check,news,install,restart,cancel,confirm,keys] = this.querySelectorAll("button");
      const output = this.querySelector("output");
      const prompt = this.querySelector("section");
      let pending = false, error = "", generation = 0;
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
        const [state, shortcuts] = await Promise.all([invoke("update_status"),invoke("shortcut_status")]);
        if (!this.isConnected || generation !== current) return;
        this.querySelector("strong").textContent = "Focus Desktop · " + state.version;
        const installed = state.phase === "installed";
        const busy = ["checking","downloading","installing","ready","restarting"].includes(state.phase);
        check.disabled = busy || installed || !prompt.hidden;
        install.hidden = state.phase !== "ready" || !state.installable;
        restart.hidden = busy || (!installed && !state.installable);
        restart.disabled = pending || !prompt.hidden;
        restart.textContent = installed ? t("Mulai ulang sekarang","Restart now") : t("Mulai ulang aplikasi","Restart app");
        restart.classList.toggle("desktop-primary", installed);
        if (restart.hidden) prompt.hidden = true;
        const hint = state.timerActive && installed ? " " + restartMessage("timer") : "";
        const message = error || statusText(state) + hint;
        if (output.textContent !== message) output.textContent = message;
        const enabled = shortcuts && shortcuts !== "unavailable";
        keys.disabled = ["pending","stopping"].includes(shortcuts);
        keys.textContent = enabled ? t("Nonaktifkan pintasan global","Disable global shortcuts") : t("Aktifkan pintasan global","Enable global shortcuts");
        this.querySelector("small").textContent = ({
          "":t("Pintasan yang disarankan", "Suggested shortcuts") + " · Ctrl+Alt+F / Ctrl+Alt+S",
          pending:t("Menunggu izin desktop…","Waiting for desktop permission…"),
          stopping:"…", unavailable:t("Portal pintasan tidak tersedia atau izin ditolak.", "Shortcut portal unavailable or permission denied.")
        })[shortcuts] ?? shortcuts;
        keys.onclick = () => run("shortcuts_enable", {enable:!enabled});
        if (this.isConnected) this.timeout = setTimeout(refresh, 1200);
        return state;
      };
      this.refreshLocale = () => {
        applyCopy();
        void refresh();
      };
      const run = async (command,args) => {
        error = "";
        let failed = false;
        try { await invoke(command,args); }
        catch { failed = true; }
        const state = await refresh();
        if (failed && state?.phase !== "failed") {
          error = t("Operasi gagal.", "Action failed.");
          if (output.textContent !== error) output.textContent = error;
        }
      };
      check.onclick = () => run("check_updates");
      news.onclick = () => whatsNew(invoke);
      install.onclick = async () => {
        install.disabled = true;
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
          const reason = await restartBlock();
          if (reason) throw reason;
          if (!this.isConnected) return;
          await invoke("restart_desktop");
          error = statusText({phase:"restarting"});
        } catch (reason) {
          pending = confirm.disabled = cancel.disabled = false;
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
