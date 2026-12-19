import {createAccountAuth} from '../core/auth.mjs';
import {getLocale} from './i18n.mjs';

export function localTopicSeconds(sessions) {
  const totals = Object.create(null);
  for (const {topicId, segments} of sessions) {
    if (!topicId || !segments) continue;
    totals[topicId] = (totals[topicId] ?? 0) +
      segments.reduce((ms,[start,end]) => ms + end - start, 0) / 1000;
  }
  return totals;
}

async function loadTotals() {
  const session = await createAccountAuth().getValidSession();
  const guard = globalThis.focusSession;
  if (!session || guard?.user.id !== session.user.id) throw Error();
  const response = await fetch('/api/data/rpc/focus_topic_seconds', {
    method:'POST', body:'{}', signal:AbortSignal.any([guard.signal,AbortSignal.timeout(15000)]),
    headers:{'Content-Type':'application/json','X-Focus-Session':session.sessionId},
  });
  if (!response.ok || guard.signal.aborted) throw Error();
  return response.json();
}

let pending;
function refresh() {
  pending = null;
  document.querySelectorAll('focus-summary').forEach(element => element.connectedCallback());
}
if (globalThis.customElements) {
  customElements.define('focus-summary',class extends HTMLElement {
    async connectedCallback() {
      const id = this.dataset.topic;
      const language = getLocale().startsWith('id');
      const request = pending ??= loadTotals();
      try {
        const totals = await request;
        if (!this.isConnected || request !== pending) return;
        const seconds = Object.hasOwn(totals,id) ? totals[id] : 0;
        const minutes = Math.floor(seconds / 60);
        this.textContent = minutes + (language ? ' menit dari Focus' : minutes === 1 ? ' minute in Focus' : ' minutes in Focus');
      } catch {
        this.textContent = language ? 'Menunggu sinkronisasi Focus' : 'Waiting for Focus to sync';
      }
    }
  });
  addEventListener('online',refresh);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) refresh(); });
}

export function focusSummary(id) {
  return /^[a-zA-Z0-9_-]{1,100}$/.test(id)
    ? '<focus-summary class="odd-card-meta" data-topic="'+id+'">…</focus-summary>' : '';
}
