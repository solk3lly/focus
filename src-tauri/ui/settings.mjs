const t = (id, en) => document.documentElement.lang.startsWith("id") ? id : en;
export const releaseNotes = {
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
    installed:t("Keluar melalui tray dan buka kembali Focus.", "Quit from the tray and reopen Focus."),
    incompatible:t("Rilis ini tidak mendukung instalasi Linux Anda.", "This release is incompatible with your Linux installation."),
    missing:t("Belum ada rilis publik. Coba lagi nanti.", "No public release is available yet. Try again later."),
    failed:t("Pemasangan gagal. Versi lama tetap tersedia.", "Installation failed. Your previous version is still available."),
    rejected:t("Unduhan atau verifikasi gagal. Versi saat ini tetap digunakan.","Download or verification failed. Your current version is unchanged.")
  })[phase] || "";
}

export function registerSettings(invoke) {
  customElements.define("focus-desktop-settings", class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = '<strong></strong><div><button type="button"></button><button type="button"></button><button type="button" hidden></button></div><output role="status"></output><div><button type="button"></button></div><small></small>';
      const [check,news,install,keys] = this.querySelectorAll("button");
      const output = this.querySelector("output");
      check.textContent = t("Periksa pembaruan","Check for Updates");
      news.textContent = t("Yang baru","What's New");
      install.textContent = t("Pasang pembaruan","Install update");
      const refresh = async () => {
        clearTimeout(this.timeout);
        if (!this.isConnected) return;
        const [state, shortcuts] = await Promise.all([invoke("update_status"),invoke("shortcut_status")]);
        this.querySelector("strong").textContent = "Focus Desktop · " + state.version;
        check.disabled = ["checking","downloading","installing","installed","ready"].includes(state.phase);
        install.hidden = state.phase !== "ready" || !state.installable;
        output.textContent = statusText(state);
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
      };
      const run = async (command,args) => {
        try { await invoke(command,args); }
        catch { output.textContent = t("Operasi gagal.", "Action failed."); }
        await refresh();
      };
      check.onclick = () => run("check_updates");
      news.onclick = () => whatsNew(invoke);
      install.onclick = () => run("install_update");
      void refresh();
    }
    disconnectedCallback() {clearTimeout(this.timeout);}
  });
}
