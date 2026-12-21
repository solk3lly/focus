import { useEffect, useId, useRef } from 'react'
import { Pause, Play, Square, X, Copy, RefreshCw, AlertTriangle, Check } from 'lucide-react'
import { Progress, defaults } from './progress.jsx'
import { percent } from '../ui/notes/folder-job.mjs'
import { scanUiState } from './scan-state.mjs'

function SignalRadar({ phase, success, failed }) {
  return (
    <div
      className={
        'dd-radar' +
        (success ? ' is-success' : '') +
        (failed ? ' is-error' : '') +
        (phase === 'index' ? ' is-indexing' : '')
      }
      aria-hidden="true"
    >
      <span className="dd-radar-ring ring-1" />
      <span className="dd-radar-ring ring-2" />
      <span className="dd-radar-core">
        {success ? (
          <svg viewBox="0 0 24 24" className="dd-check-svg">
            <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : failed ? (
          <AlertTriangle />
        ) : (
          <svg viewBox="0 0 32 32" className="dd-signal-mark">
            <circle cx="9.5" cy="16" r="3" fill="currentColor" />
            <rect x="15.5" y="13" width="10.5" height="6" rx="3" fill="currentColor" className="dd-dash-pulse" />
          </svg>
        )}
      </span>
    </div>
  )
}

export function FolderScanModal({
  job,
  prefs,
  elapsedMs = 0,
  completionElapsedMs = 0,
  onPauseToggle,
  onCancel,
  onBackground,
  onRetryFailed,
  onFinish,
}) {
  const dialogRef = useRef()
  const titleId = useId()
  const ui = scanUiState(job, { modalOpen: true, elapsedMs, completionElapsedMs })

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    if (ui.showModal && !el.open) el.showModal()
    if (!ui.showModal && el.open) el.close()
  }, [ui.showModal])

  useEffect(() => {
    if (ui.autoClose && !ui.showModal) onFinish?.()
  }, [ui.autoClose, ui.showModal, onFinish])

  if (!job || !ui.showModal) return null

  const p = { ...defaults, ...prefs }
  const pct = percent(job)
  const waitedSec = Math.max(0.01, (elapsedMs - (job.waited || 0)) / 1000)
  const rate = job.processed / waitedSec
  const remaining = job.total ? Math.max(0, job.total - job.processed) : 0
  const etaSec = rate > 0.2 && remaining > 0 ? Math.ceil(remaining / rate) : null
  const failed = job.failed || []
  const fileLabel = (job.current || '').split('/').pop() || ''

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={'notes-dialog dd-scan-modal' + (ui.showSuccess ? ' is-success' : '')}
      onCancel={(e) => {
        e.preventDefault()
        if (ui.active) onBackground?.()
        else onFinish?.()
      }}
    >
      <header className="dd-scan-header">
        <h2 id={titleId}>
          {ui.showSuccess ? 'Folder ready' : ui.showErrorReport ? 'Folder scan report' : 'Open Folder'}
        </h2>
        <button
          type="button"
          className="dd-icon-btn"
          aria-label={ui.active ? 'Run in background' : 'Close'}
          title={ui.active ? 'Continue scanning in background' : 'Close'}
          onClick={ui.active ? onBackground : onFinish}
        >
          <X aria-hidden="true" />
        </button>
      </header>

      <div className="dd-scan-stage">
        <SignalRadar phase={job.phase} success={ui.showSuccess} failed={ui.showErrorReport} />
        <p className="dd-scan-phase" role="status" aria-live="polite">
          {ui.showSuccess
            ? `${(job.total ?? job.found ?? 0).toLocaleString('en-US')} files ready`
            : ui.phaseLabel}
        </p>
        <div className="dd-scan-meter">
          <Progress
            prefs={p}
            value={ui.showSuccess ? 100 : pct}
            paused={job.paused}
            label="Folder scan progress"
          />
          <div className="dd-scan-metrics">
            <span className="dd-tabular">
              {pct == null ? '…' : `${pct}%`}
            </span>
            <span className="dd-tabular">
              {job.processed.toLocaleString('en-US')}
              {job.total != null ? ` / ${job.total.toLocaleString('en-US')}` : ''} files
            </span>
            {p.rate && ui.active && !job.paused && (
              <span className="dd-tabular">{Math.round(rate)} files/s</span>
            )}
            {p.eta && ui.active && !job.paused && etaSec != null && (
              <span className="dd-tabular">{etaSec}s left</span>
            )}
          </div>
        </div>
        {p.file && ui.active && fileLabel && (
          <div key={fileLabel} className="dd-scan-ticker" title={job.current}>
            {fileLabel}
          </div>
        )}
      </div>

      {ui.showErrorReport && (
        <div className="dd-scan-errors">
          <div className="dd-scan-errors-head">
            <strong>
              {failed.length} {failed.length === 1 ? 'file could not' : 'files could not'} be read
            </strong>
            <button
              type="button"
              className="dd-btn-secondary"
              onClick={() => navigator.clipboard?.writeText(failed.join('\n')).catch(() => {})}
            >
              <Copy aria-hidden="true" />
              Copy list
            </button>
          </div>
          <ul className="dd-scan-error-list">
            {failed.slice(0, 200).map((path) => (
              <li key={path}>
                <AlertTriangle aria-hidden="true" />
                <span>{path || '(workspace root)'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <footer className="dd-scan-actions">
        {ui.active ? (
          <>
            <button type="button" className="dd-btn-secondary" onClick={onPauseToggle}>
              {job.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
              {job.paused ? 'Resume' : 'Pause'}
            </button>
            <button type="button" className="dd-btn-danger" onClick={onCancel}>
              <Square aria-hidden="true" />
              Cancel scan
            </button>
            <button type="button" className="dd-btn-primary" onClick={onBackground}>
              Run in background
            </button>
          </>
        ) : ui.showErrorReport ? (
          <>
            <button type="button" className="dd-btn-secondary" onClick={onRetryFailed}>
              <RefreshCw aria-hidden="true" />
              Retry failed
            </button>
            <button type="button" className="dd-btn-primary" onClick={onFinish}>
              <Check aria-hidden="true" />
              Finish
            </button>
          </>
        ) : (
          <button type="button" className="dd-btn-primary" onClick={onFinish}>
            <Check aria-hidden="true" />
            Finish
          </button>
        )}
      </footer>
    </dialog>
  )
}

export function SidebarScanPill({
  job,
  prefs,
  elapsedMs = 0,
  completionElapsedMs = 0,
  onOpenModal,
  onDismiss,
}) {
  const ui = scanUiState(job, { modalOpen: false, elapsedMs, completionElapsedMs })
  if (!job || !ui.showMiniPill) return null
  const pct = percent(job)
  return (
    <div className={'dd-scan-pill' + (ui.showSuccess ? ' is-success' : '') + (ui.showErrorReport ? ' is-error' : '')}>
      <button type="button" className="dd-scan-pill-main" onClick={onOpenModal}>
        <span className="dd-scan-pill-row">
          {ui.showSuccess ? (
            <Check aria-hidden="true" />
          ) : ui.showErrorReport ? (
            <AlertTriangle aria-hidden="true" />
          ) : (
            <span className="dd-pill-dot" aria-hidden="true" />
          )}
          <span className="dd-scan-pill-label">
            {ui.showSuccess ? 'Folder ready' : ui.phaseLabel}
          </span>
          <span className="dd-tabular">{pct == null ? '…' : `${pct}%`}</span>
        </span>
        {!ui.showSuccess && (
          <Progress prefs={{ ...defaults, ...prefs, height: 4 }} value={pct} paused={job.paused} label="Background scan" />
        )}
      </button>
      {ui.showErrorReport && onDismiss && (
        <button type="button" className="dd-pill-close" aria-label="Dismiss scan notice" onClick={onDismiss}>
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
