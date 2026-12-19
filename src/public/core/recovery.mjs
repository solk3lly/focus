import {flushClientState, listUserBackups, studyRequest} from './client-state.mjs';

export async function openRecovery(isBusy) {
  const dialog = document.createElement('dialog');
  const add = (tag,text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    dialog.append(el);
    return el;
  };
  const id = document.documentElement.lang.startsWith('id');
  const t = (a,b) => id ? a : b;
  dialog.className = 'recovery-list';
  add('h2',t('Pulihkan cadangan','Restore a backup'));
  const status = add('p',t('Akhiri timer dan tutup tab lain. Pemulihan mengganti data belajar, pustaka, dan preferensi. Cadangan baru dibuat sebelum pemulihan.',
    'Finish the timer and close other tabs first. Restoring replaces study records, your library and preferences. A safety copy is saved first.'));
  status.role = 'status';
  const rows = (await listUserBackups()).filter(b=>['full','manual'].includes(b.kind));
  if (!rows.length) add('p', t('Belum ada cadangan.', 'No backups yet.'));
  let restoring = false;
  for (const b of rows) {
    const label = [new Date(b.created_at).toLocaleString(),b.label,b.checksum.slice(0,10)].join(' · ');
    const button = add('button',label);
    button.onclick = async () => {
      if (restoring || !confirm(t('Pulihkan cadangan ini?','Restore this backup?')+'\n'+label)) return;
      restoring = true;
      try {
        if (!await flushClientState() || isBusy()) throw Error();
        await studyRequest('restore_study_backup',{p_id:b.id,p_checksum:b.checksum});
        location.reload();
      } catch {
        restoring = false;
        status.textContent = t('Periksa timer, penyimpanan, dan koneksi database sebelum mencoba lagi.',
          'Check the timer, pending saves and database connection. Refresh before retrying.');
        status.scrollIntoView();
      }
    };
  }
  add('button',t('Tutup','Close')).onclick = () => { if (!restoring) dialog.close(); };
  dialog.oncancel = e => { if (restoring) e.preventDefault(); };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
