import {createAccountAuth, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH} from "./core/auth.mjs";
import {productLanguage, projectMark} from "./views/project-switcher.mjs";
import {ODD_HOME, projectHome, resolveDefaultProductHref} from "./core/project-routes.mjs";

const strings = {
  en: {
    signin: "Sign in", signup: "Create account",
    email: "Email address", password: "Password", newPassword: "New password (at least 8 characters)",
    retry: "Try again", show: "Show", hide: "Hide",
    newHere: "Don’t have an account?", member: "Already have an account?",
    badEmail: "Enter a valid email address.", missing: "Enter your password.", short: "Use at least 8 characters.", long: "Use at most 128 characters.",
    errors: {
      invalid_credentials: "The email or password is incorrect. If you’re new, choose Create account.",
      email_in_use: "This email is already registered. Choose Sign in instead.",
    },
    unavailable: "We couldn’t verify your session. Please try again.", failed: "Check your details or try again later.",
    language: "Language", pending: "Verifying your session…",
  },
  id: {
    signin: "Masuk", signup: "Buat akun",
    email: "Alamat email", password: "Kata sandi", newPassword: "Kata sandi baru (minimal 8 karakter)",
    retry: "Coba lagi", show: "Lihat", hide: "Tutup",
    newHere: "Belum punya akun?", member: "Sudah punya akun?",
    badEmail: "Masukkan alamat email yang valid.", missing: "Masukkan kata sandi.", short: "Gunakan minimal 8 karakter.", long: "Gunakan maksimal 128 karakter.",
    errors: {
      invalid_credentials: "Email atau kata sandi tidak cocok. Jika belum punya akun, pilih Buat akun.",
      email_in_use: "Email ini sudah terdaftar. Pilih Masuk.",
    },
    unavailable: "Sesi Anda belum dapat diverifikasi. Silakan coba lagi.", failed: "Periksa data Anda atau coba lagi nanti.",
    language: "Bahasa", pending: "Memverifikasi sesi…",
  },
};
const $ = selector => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const base = new URL(location.href || location.origin);
const explicitNextParam = params.get("next") || "";
const hasExplicitDestination = Boolean(explicitNextParam && explicitNextParam !== ODD_HOME);
let target = new URL(ODD_HOME, base);
try {
  const next = new URL(explicitNextParam || ODD_HOME, base);
  if (location.hash && !location.hash.includes("=")) next.hash = location.hash;
  const home = projectHome(next);
  if (next.origin === base.origin && next.protocol === base.protocol && next.host === base.host && home) {
    target = new URL(home + next.search + next.hash, base);
  }
} catch { /* keep Odd Subject as the default */ }
const odd = target.pathname === ODD_HOME;
const project = odd ? "odd-subject" : "focus";
const mark = projectMark(project);
$('link[rel="icon"]').href = `data:image/svg+xml,${encodeURIComponent(mark)}`;
history.replaceState(null, "", location.pathname + location.search);
const explicitLang = params.get("lang");
let langPicked = explicitLang === "id" || explicitLang === "en";
let mode = "signin";
let lang = explicitLang === "id" || explicitLang === "en"
  ? explicitLang
  : document.documentElement.lang?.toLowerCase().startsWith("id")
    ? "id"
    : productLanguage() === "id" ? "id" : "en";
const form = $("form"), status = $("#status"), submit = $("#submit"), pending = $("#pending");
const auth = createAccountAuth();

function reveal(visible) {
  form.password.type = visible ? "text" : "password";
  const text = strings[lang];
  $("#reveal").textContent = visible ? text.hide : text.show;
  $("#reveal").ariaLabel = `${$("#reveal").textContent} ${text.password.toLowerCase()}`;
}
$("#reveal").onclick = () => reveal(form.password.type === "password");
function fieldError(key, message = "") {
  form[key].ariaInvalid = String(Boolean(message));
  $(`#${key}-error`).textContent = message;
}
form.noValidate = true;
for (const key of ["email", "password"]) {
  form[key].oninput = () => {
    fieldError(key);
    status.textContent = "";
  };
}
function render(view) {
  mode = view;
  const text = strings[lang];
  document.documentElement.lang = lang;
  $("#language").value = lang;
  $("#language").ariaLabel = text.language;
  const picker = $("project-switcher");
  picker.setAttribute("project", project);
  picker.connectedCallback();
  $("h1").textContent = text[view === "retry" ? "signin" : view];
  $("#email-label span").textContent = text.email;
  $("#password-label span").textContent = view === "signin" ? text.password : text.newPassword;
  $("#email-label").hidden = form.email.disabled = view === "retry";
  $("#password-label").hidden = form.password.disabled = view === "retry";
  form.password.autocomplete = view === "signin" ? "current-password" : "new-password";
  form.password.minLength = view === "signin" ? 1 : 8;
  fieldError("email");
  fieldError("password");
  reveal(false);
  $("#account-prompt").textContent = view === "retry" ? "" : view === "signin" ? text.newHere : text.member;
  submit.textContent = text[view];
  $("#signup").textContent = view === "signin" ? text.signup : text.signin;
  status.textContent = view === "retry" ? text.unavailable : "";
  pending.hidden = true;
  $("header").hidden = $("section").hidden = false;
}
$("#language").onchange = event => {
  lang = event.target.value === "id" ? "id" : "en";
  langPicked = true;
  const nextUrl = new URL(location.href);
  nextUrl.searchParams.set("lang", lang);
  history.replaceState(null, "", nextUrl.pathname + nextUrl.search);
  render(mode);
};
$("#signup").onclick = () => { form.password.value = ""; render(mode === "signin" ? "signup" : "signin"); };
async function enter(session) {
  if (!session || auth.readSession()?.sessionId !== session.sessionId) throw new Error();
  status.textContent = strings[lang].pending;
  const response = await fetch("/auth/session", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({sessionId: session.sessionId}),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401) {
    render("signin");
    status.textContent = strings[lang].unavailable;
    return;
  }
  const verified = await response.json();
  if (!response.ok || verified.user !== session.user.id) throw new Error();
  if (langPicked || mode === "signup") {
    await fetch("/api/data/rpc/save_user_client_state", {
      method: "POST",
      headers: {"Content-Type": "application/json", "X-Focus-Session": session.sessionId},
      body: JSON.stringify({p_patch: {locale: lang === "id" ? "id-ID" : "en-GB"}}),
      signal: AbortSignal.timeout(10000),
    }).catch(() => {});
  }
  let finalHref = target.href;
  if (!hasExplicitDestination) {
    try {
      const stateRes = await fetch("/api/data/user_client_state", {
        method: "GET",
        headers: {"X-Focus-Session": session.sessionId},
        signal: AbortSignal.timeout(8000),
      });
      if (stateRes.ok) {
        const rows = await stateRes.json();
        const row = Array.isArray(rows) ? rows[0] : null;
        const resolvedPath = resolveDefaultProductHref({
          defaultProduct: row?.ui_preferences?.defaultProduct,
          lastProduct: row?.study_options?.lastProduct,
        });
        finalHref = new URL(resolvedPath, base).href;
      }
    } catch { /* fall back to default target */ }
  }
  location.replace(finalHref);
}
async function attempt(callback) {
  submit.disabled = $("#signup").disabled = true;
  try { await callback(); }
  catch (error) {
    if (!auth || !error.status || error.status >= 500) {
      render("retry");
      if (error.code==="keyring_unavailable") status.textContent = lang==="id"
        ? "Buka kunci keyring desktop dan pastikan Secret Service aktif. Coba masuk lagi."
        : "Unlock your desktop keyring and check that Secret Service is running, then sign in again.";
      else if (globalThis.__TAURI__ && error.status===503) status.textContent = lang==="id"
        ? "Periksa layanan PostgreSQL lokal focus-web-postgres lalu coba lagi."
        : "Check the local focus-web-postgres service, then retry.";
    }
    else {
      const text = strings[lang];
      const nextMode = viewMode(mode);
      render(nextMode);
      const code = error.code ?? (nextMode === "signup" && error.status === 409 ? "email_in_use" : "");
      status.textContent = Object.hasOwn(text.errors, code) ? text.errors[code] : text.failed;
    }
  } finally { submit.disabled = $("#signup").disabled = false; }
}
const viewMode = current => current === "retry" ? "signin" : current;
form.onsubmit = event => {
  event.preventDefault();
  if (mode !== "retry") {
    const text = strings[lang];
    const emailError = !form.email.validity.valid || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.value) ? text.badEmail : "";
    const passwordError = !form.password.value ? text.missing :
      form.password.value.length > MAX_PASSWORD_LENGTH ? text.long :
      mode === "signup" && form.password.value.length < MIN_PASSWORD_LENGTH ? text.short : "";
    fieldError("email", emailError);
    fieldError("password", passwordError);
    if (emailError || passwordError) {
      status.textContent = "";
      (emailError ? form.email : form.password).focus();
      return;
    }
  }
  attempt(async () => {
    if (mode === "retry") return location.reload();
    const email = form.email.value, password = form.password.value;
    if (mode === "signin") return enter(await auth.signIn(email, password));
    return enter((await auth.signUp(email, password)).session);
  });
};

if (!params.has("signedout") && !params.has("switch") && document.documentElement.dataset.signedIn === "true") {
  let finalHref = target.href;
  if (!hasExplicitDestination) {
    try {
      const existingSession = auth.readSession();
      const stateRes = await fetch("/api/data/user_client_state", {
        method: "GET",
        headers: existingSession?.sessionId ? {"X-Focus-Session": existingSession.sessionId} : {},
        signal: AbortSignal.timeout(8000),
      });
      if (stateRes.ok) {
        const rows = await stateRes.json();
        const row = Array.isArray(rows) ? rows[0] : null;
        const resolvedPath = resolveDefaultProductHref({
          defaultProduct: row?.ui_preferences?.defaultProduct,
          lastProduct: row?.study_options?.lastProduct,
        });
        finalHref = new URL(resolvedPath, base).href;
      }
    } catch { /* fall back to default target */ }
  }
  location.replace(finalHref);
} else {
  render("signin");
}
