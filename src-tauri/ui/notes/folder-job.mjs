export function percent({ total, processed }) {
  return total == null ? null : total === 0 ? 100 : Math.min(100, Math.floor((processed * 100) / total))
}
export function folderJob(workspaceId, jobId) {
  return {
    workspaceId,
    jobId,
    phase: 'discover',
    found: 0,
    processed: 0,
    total: null,
    failed: [],
    skipped: [],
    paused: false,
    accept(page) {
      if (page.workspaceId !== workspaceId || page.jobId !== jobId || this.phase === 'cancelled')
        return false
      const { entries, failed = [], skipped = [], ...info } = page
      Object.assign(this, info)
      this.failed.push(...failed)
      this.skipped.push(...skipped)
      if (this.phase === 'done' && this.failed.length) this.phase = 'partial'
      return true
    },
    cancel() {
      this.phase = 'cancelled'
    },
  }
}
