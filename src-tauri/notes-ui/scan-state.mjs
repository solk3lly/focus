// Pure state machine for Open Folder scan modal & auto-dismissing sidebar progress pill.

export const ANTI_FLICKER_MS = 300
export const AUTO_CLOSE_MS = 750
export const PILL_FLASH_MS = 1200

export function scanPhaseLabel(job) {
  if (!job) return ''
  if (job.paused) return 'Paused'
  const failed = job.failed?.length || 0
  switch (job.phase) {
    case 'starting':
    case 'discover':
      return 'Scanning folder'
    case 'index':
      return 'Reading files'
    case 'done':
      return failed > 0 ? 'Completed with issues' : 'Ready'
    case 'partial':
      return 'Completed with issues'
    case 'cancelled':
      return 'Scan cancelled'
    default:
      return 'Scanning folder'
  }
}

export function scanUiState(
  job,
  { modalOpen = false, elapsedMs = 0, completionElapsedMs = 0 } = {},
) {
  if (!job) {
    return {
      active: false,
      done: false,
      showModal: false,
      showMiniPill: false,
      autoClose: false,
      showErrorReport: false,
      showSuccess: false,
      phaseLabel: '',
    }
  }
  const active = ['starting', 'discover', 'index'].includes(job.phase)
  const done = ['done', 'partial', 'cancelled'].includes(job.phase)
  const failedCount = job.failed?.length || 0
  const phaseLabel = scanPhaseLabel(job)

  if (job.silent) {
    return {
      active,
      done,
      showModal: false,
      showMiniPill: false,
      autoClose: false,
      showErrorReport: false,
      showSuccess: false,
      phaseLabel,
    }
  }

  if (job.phase === 'cancelled') {
    return {
      active: false,
      done: true,
      showModal: Boolean(modalOpen),
      showMiniPill: false,
      autoClose: false,
      showErrorReport: false,
      showSuccess: false,
      phaseLabel,
    }
  }

  if (done && failedCount === 0) {
    const fast = elapsedMs < ANTI_FLICKER_MS
    const showModal = Boolean(modalOpen) && !fast && completionElapsedMs < AUTO_CLOSE_MS
    const showMiniPill = !modalOpen && !fast && !job.dismissed && completionElapsedMs < PILL_FLASH_MS
    return {
      active: false,
      done: true,
      showModal,
      showMiniPill,
      autoClose: true,
      showErrorReport: false,
      showSuccess: !fast,
      phaseLabel,
    }
  }

  if (done && failedCount > 0) {
    return {
      active: false,
      done: true,
      showModal: Boolean(modalOpen),
      showMiniPill: !modalOpen && !job.dismissed,
      autoClose: false,
      showErrorReport: true,
      showSuccess: false,
      phaseLabel,
    }
  }

  // Active scan (discover / index) — respect 300ms anti-flicker delay before popping modal.
  return {
    active,
    done: false,
    showModal: Boolean(modalOpen) && elapsedMs >= ANTI_FLICKER_MS,
    showMiniPill: !modalOpen && !job.dismissed,
    autoClose: false,
    showErrorReport: false,
    showSuccess: false,
    phaseLabel,
  }
}
