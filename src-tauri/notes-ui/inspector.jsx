import { useEffect, useState } from 'react'
import { Pin, Star, Tag, ListTree, Link2, X } from 'lucide-react'
import { parseMarkdown } from './markdown.mjs'
import { graph, refList } from './library.jsx'
import { dailyRelated, referenceState } from './context.mjs'

export function Inspector({
  doc,
  state,
  desktop,
  onJumpHeading,
  onOpenFile,
  onBookmark,
  onPairFolder,
  onClose,
}) {
  const isMarkdown = !doc?.kind || doc.kind === 'markdown'
  const data = isMarkdown && doc?.writer
    ? parseMarkdown(doc.writer.text, { indexOnly: true })
    : { outline: [], tags: [], meta: {}, yamlError: '' }
  const g = state ? graph(state) : null
  const refs = refList(data.meta)
  const [result, setResult] = useState(null)
  const owner = desktop?.owner?.() || null
  const folder = state?.workspace?.id || ''
  const paired = Boolean(state?.workspace?.paired)
  const study =
    paired && result?.owner === owner && result?.folder === folder && !desktop?.profile?.pendingStudy
      ? result.study
      : null
  const day = doc?.path?.match(/^Daily Notes\/(\d{4}-\d\d-\d\d)\.md$/)?.[1]

  useEffect(() => {
    let live = true,
      busy = false
    setResult(null)
    async function read() {
      if (busy || !doc || (!day && !refs.length) || !paired || !desktop?.studySummary) return
      busy = true
      try {
        const next = await desktop.studySummary(day, refs, folder)
        if (live) setResult({ owner, folder, study: next })
      } catch {
        if (live) setResult(null)
      } finally {
        busy = false
      }
    }
    read()
    const timer = setInterval(read, 30000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [doc?.path, day, owner, folder, paired, JSON.stringify(refs)])

  if (!doc) return null

  const backlinks = g?.backlinks?.get(doc.path) || []
  const duplicates = g?.ids?.get(data.meta?.dotdash_id) || []
  const pinned = Boolean(state?.library?.pins?.includes?.(doc.path))
  const favorited = Boolean(state?.library?.favorites?.includes?.(doc.path))

  return (
    <aside className="dd-inspector" aria-label="Note details">
      <header className="dd-inspector-head">
        <span>Details</span>
        <button type="button" className="dd-icon-btn" aria-label="Close inspector" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </header>

      <div className="dd-inspector-body">
        <div className="dd-inspector-actions">
          <button
            type="button"
            className={pinned ? 'selected' : ''}
            onClick={() => onBookmark?.('pins')}
          >
            <Pin aria-hidden="true" />
            {pinned ? 'Pinned' : 'Pin'}
          </button>
          <button
            type="button"
            className={favorited ? 'selected' : ''}
            onClick={() => onBookmark?.('favorites')}
          >
            <Star aria-hidden="true" />
            {favorited ? 'Favorited' : 'Favorite'}
          </button>
        </div>

        {data.yamlError && (
          <p className="dd-inspector-error" role="alert">
            {data.yamlError}
          </p>
        )}

        {data.tags.length > 0 && (
          <section className="dd-inspector-section">
            <h3>
              <Tag aria-hidden="true" />
              Tags
            </h3>
            <div className="dd-inspector-tags">
              {data.tags.map((tag) => (
                <span key={tag}>#{tag}</span>
              ))}
            </div>
          </section>
        )}

        {duplicates.length > 1 && (
          <section className="dd-inspector-section">
            <h3>Duplicate ID</h3>
            {duplicates.map((p) => (
              <button key={p} type="button" className="dd-inspector-link" onClick={() => onOpenFile?.(p)}>
                {p}
              </button>
            ))}
          </section>
        )}

        {data.outline.length > 0 && (
          <section className="dd-inspector-section">
            <h3>
              <ListTree aria-hidden="true" />
              Outline
            </h3>
            {data.outline.map((h) => (
              <button
                key={h.from}
                type="button"
                className="dd-inspector-link"
                style={{ paddingLeft: 6 + (h.level - 1) * 10 }}
                onClick={() => onJumpHeading?.(h.from)}
              >
                {h.title}
              </button>
            ))}
          </section>
        )}

        <section className="dd-inspector-section">
          <h3>
            <Link2 aria-hidden="true" />
            {state?.job?.phase === 'done' ? 'Backlinks' : 'Backlinks · partial'}
          </h3>
          {backlinks.length > 0 ? (
            backlinks.map((p) => (
              <button key={p} type="button" className="dd-inspector-link" onClick={() => onOpenFile?.(p)}>
                {p}
              </button>
            ))
          ) : (
            <small className="dd-muted">No backlinks yet.</small>
          )}
        </section>

        {(day || refs.length > 0) && !paired && (
          <section className="dd-inspector-section">
            <button type="button" className="dd-btn-secondary" onClick={onPairFolder}>
              Pair folder with signed-in account
            </button>
          </section>
        )}

        {day && (
          <section className="dd-inspector-section">
            <h3>Focus</h3>
            <small className="dd-muted">
              {study
                ? `${Math.floor(study.seconds / 60)} min · ${study.count} sessions`
                : 'Unavailable'}
            </small>
            {study &&
              dailyRelated(state.docs, { paired, daySessions: study.daySessions })
                .filter((p) => p !== doc.path)
                .map((p) => (
                  <button key={p} type="button" className="dd-inspector-link" onClick={() => onOpenFile?.(p)}>
                    {p}
                  </button>
                ))}
          </section>
        )}

        {refs.length > 0 && (
          <section className="dd-inspector-section">
            <h3>Linked references</h3>
            {refs.map((r, i) => {
              const status = referenceState(r, { paired, ...study })
              return (
                <button
                  key={i}
                  type="button"
                  className="dd-inspector-link"
                  disabled={status === 'unpaired' || status === 'unavailable'}
                  onClick={async () => {
                    if (!(await desktop.followReference(r, folder).catch(() => false))) {
                      alert('Source unavailable. Check your account and pending saves.')
                    }
                  }}
                >
                  {r.kind} · {r.id || r.materialId} {r.page ? `p. ${r.page}` : ''} · {status}
                </button>
              )
            })}
          </section>
        )}
      </div>
    </aside>
  )
}
