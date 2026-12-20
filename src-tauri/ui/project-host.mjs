const routes = { 'odd-subject': '/', focus: '/focus/', 'dot-dash': '/dot-dash/' }
export function projectHost(start, prepareLeave, navigate, reconnect) {
  let attempt = null,
    switching = false
  const host = {
    status: 'starting',
    error: null,
    info: null,
    retry() {
      if (attempt) return attempt
      host.status = 'starting'
      attempt = Promise.resolve()
        .then(start)
        .then(
          (info) => {
            host.info = info
            host.status = info ? 'ready' : 'signed-out'
            host.error = null
          },
          (error) => {
            host.info = null
            host.error = String(error)
            host.status = 'failed'
          },
        )
        .finally(() => {
          attempt = null
        })
      return attempt
    },
    prepareLeave,
    async switchProject(id, context = {}) {
      if (!Object.hasOwn(routes, id) || switching) return false
      switching = true
      try {
        if (id !== 'dot-dash' && host.status === 'failed') await (reconnect ?? host.retry)()
        if (id !== 'dot-dash' && attempt) await attempt
        if (id !== 'dot-dash' && host.status === 'failed') return false
        if (!(await prepareLeave('switch'))) return false
        const target = routes[id] + (context.search || '') + (context.hash || '')
        if (id !== 'dot-dash' && host.status === 'signed-out') {
          navigate('/auth?next=' + encodeURIComponent(target))
          return true
        }
        navigate(target)
        return true
      } finally {
        switching = false
      }
    },
  }
  return host
}

// Provide the study client with the same identity as Focus without session.js
// redirecting away from an open editor when the study session expires.
export function notesSession(info, signal) {
  return Object.freeze({
    user: Object.freeze({ id: info.user, email: info.email || '' }),
    sessionId: info.sessionId,
    signal,
  })
}
