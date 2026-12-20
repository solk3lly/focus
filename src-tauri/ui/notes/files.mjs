export const command = (op, params = {}) =>
  window.__TAURI__.core.invoke('note_command', { arg: { ...params, op } })
export const chooseFolder = () => command('folder')
export const chooseFile = () => command('file')
export const readNote = (handle) => command('read', handle)
export const saveNote = (handle, text, revision) => command('save', { ...handle, text, revision })
