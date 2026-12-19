
const t = (id,en)=>document.documentElement.lang.startsWith("id") ? id : en;

export async function readyToLeave(desktop,client,writes,{quit=false}={}) {
  if (desktop?.app && !await desktop.app.prepareQuit()) return false;
  if (client && (!await client.flushClientState() || !await client.clientStateSaved())) return false;
  if (quit && client?.getClientState().timer_pending.length) return false;
  return !writes() && !desktop?.librarySaving?.() && !desktop?.timerBusy?.();
}

export function registerPreferences(invoke,client) {
  customElements.define("focus-preferences",class extends HTMLElement {
    refreshLocale() {
      if (this.isConnected) void this.connectedCallback();
    }
    async connectedCallback() {
      this.replaceChildren();
      const section = this.getAttribute?.("section") || "all";
      const showStartup = section === "all" || section === "startup";
      const showNotifications = section === "all" || section === "notifications";
      const desktopPrefs = client.getClientState().study_options?.desktop;
      const preferences = desktopPrefs && typeof desktopPrefs === "object" && !Array.isArray(desktopPrefs) ? desktopPrefs : {};
      const status = document.createElement("output");
      status.setAttribute?.("role", "status");
      const add = (caption,type,value,save) => {
        const label = document.createElement("label");
        const field = document.createElement("input");
        field.type=type;
        if (type==="checkbox") field.checked=value;
        else {
          field.value=value;
          field.maxLength=180;
          field.placeholder=t("Teks bawaan","Default message");
          // Prevent Enter inside an embedded text field from submitting an outer Settings form.
          field.onkeydown = event => {
            if (event.key === "Enter") {
              event.preventDefault();
              field.blur();
            }
          };
        }
        field.onchange=async ()=>{
          field.disabled=true;
          status.textContent="";
          try {
            await save(type==="checkbox" ? field.checked : field.value.trim());
            status.textContent=t("Tersimpan","Saved");
          } catch(error) {
            status.textContent=error instanceof Error ? error.message : String(error);
          } finally {field.disabled=false;}
        };
        label.append(caption,field);
        this.append(label);
        return field;
      };
      let login;
      if (showStartup) {
        login = add(t("Buka saat masuk","Launch at login"),"checkbox",false,async enabled=>{
          try {
            await invoke("launch_at_login",{enabled});
          } catch (error) {
            login.checked = !enabled;
            throw error;
          }
        });
        login.disabled=true;
      }
      if (showNotifications) {
        const save=key=>async value=>{
          const current = client.getClientState().study_options?.desktop;
          const desktop={...(current && typeof current === "object" && !Array.isArray(current) ? current : {}),[key]:value};
          if (!await client.patchClientState({study_options:{desktop}},{immediate:true})) {
            throw Error(t("Belum tersimpan. Gunakan Coba lagi untuk menyimpan perubahan.","Not saved yet. Use Retry to save your change."));
          }
          const app = window.focusDesktop?.app;
          if (app) window.focusDesktop.syncTimer?.(app.state.timer,app.state.idleGap);
          window.focusDesktop?.tick?.();
        };
        for (const [key,label] of [["study",t("Sesi selesai","Study complete")],["break",t("Jeda selesai","Break complete")]]) {
          add(label,"checkbox",preferences[key+"Enabled"]!==false,save(key+"Enabled"));
          add(label+" · "+t("Teks","Message"),"text",preferences[key+"Text"] || "",save(key+"Text"));
        }
      }
      this.append(status);
      if (login) {
        try {
          login.checked=await invoke("launch_at_login",{enabled:null});
          login.disabled=false;
        } catch (error) {status.textContent=String(error);}
      }
    }
  });
}

export async function connectOddTimer(desktop,client) {
  const {timerReading} = await import("./core/timer.mjs");
  const {createPostgresClient} = await import("./core/postgres-client.mjs");
  const {transitionStartOrToggle,transitionFinishStudy,transitionEndRest,serializeRemoteDraft} = await import("./core/timer-session.mjs");
  const {studyDay} = await import("./shared/model.mjs");
  const api=createPostgresClient({storage:null});
  let draft, busy=false, problem=false, snapshot, saving=false;
  desktop.timerBusy=()=>saving;
  function paint() {
    const el=document.querySelector("odd-timer");
    if (!el) return;
    const timer=draft?.timer;
    if (!timer && !problem) { el.replaceChildren(); return; }
    const action=el.querySelector("button") || document.createElement("button");
    action.disabled=false;
    action.type="button";
    action.className="btn quiet";
    if (problem) {
      action.textContent=t("Sinkronkan ulang timer","Retry timer sync");
      action.onclick=desktop.tick;
    } else {
      const reading=timerReading(timer,Date.now());
      const label=timer.rest ? t("Jeda","Break") : timer.active?.started==null ? t("Lanjut","Resume") : t("Jeda","Pause");
      action.textContent=label+" · "+Math.floor(reading.seconds/60)+":"+String(reading.seconds%60).padStart(2,"0");
      action.disabled=!!timer.rest || !!draft.idleGap;
      action.onclick=desktop.toggle;
    }
    if (action.isConnected) return;
    const link=document.createElement("a");
    link.href="/focus/#timer";
    link.textContent="Focus";
    el.append(action,link);
  }
  async function sync(toggle=false) {
    if (busy) return;
    busy=true;
    saving=toggle;
    try {
      const now=Date.now();
      const result=await api.loadProgress({view:"timer",day:studyDay(now)},snapshot);
      snapshot=result.snapshot;
      draft=result.remoteDraft;
      const timer=draft?.timer;
      const pending=client.getClientState().timer_pending;
      if (timer && !draft.idleGap && !pending.length) {
        if (timerReading(timer,now).done) {
          const end=timer.rest ? transitionEndRest : transitionFinishStudy;
          const {command,timer:ended}=end(timer,[],{now,autoFinished:true});
          if (command) {
            saving=true;
            await api.applyCommand(command,snapshot);
            desktop.syncTimer({},null,command.id,timer.rest?"break":"study");
            draft=null;
            if (timer.active && ended.nextRest && client.getClientState().study_options.autoBreak) {
              ended.rest={id:crypto.randomUUID(),kind:"rest",started:now,until:now+ended.nextRest};
              ended.nextRest=0;
              const rest=serializeRemoteDraft({timer:ended,updatedAt:Date.now()+1});
              if (!await api.syncActiveTimer(rest)) throw Error();
              draft=rest;
            }
          }
        } else if (toggle && timer.active) {
          saving=true;
          const next=transitionStartOrToggle(timer,{now});
          if (next) {
            const updatedAt=Math.max(now,draft.updatedAt+1);
            const changed=serializeRemoteDraft({...draft,...next,updatedAt});
            if (!await api.syncActiveTimer(changed)) throw Error();
            draft=changed;
          }
        }
      } else if (toggle && !timer) location.assign("/focus/#timer");
      desktop.syncTimer(draft?.timer || {},draft?.idleGap);
      problem=false;
    } catch { problem=true; }
    finally {busy=false;saving=false;paint();}
  }
  desktop.toggle=()=>sync(true);
  desktop.tick=()=>sync();
  desktop.restartBlock=()=>busy || problem ? "saving" : draft?.timer ? "timer" : null;
  customElements.define("odd-timer",class extends HTMLElement {connectedCallback(){paint();}});
  setInterval(paint,1000);
  window.addEventListener("online",desktop.tick);
  await sync();
}
