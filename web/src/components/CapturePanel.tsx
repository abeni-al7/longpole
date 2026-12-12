import { Radio, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ms } from '@longpole/core'
import {
  endSession,
  exportVariables,
  listTraces,
  savedSession,
  startSession,
  watch,
  type CaptureSession,
  type CapturedTrace,
} from '../lib/capture'
import { Copy } from './Copy'

interface Props {
  onOpen: (session: CaptureSession, trace: CapturedTrace) => void
  onClose: () => void
}

export function CapturePanel({ onOpen, onClose }: Props) {
  const [session, setSession] = useState<CaptureSession | null>(savedSession)
  const [traces, setTraces] = useState<CapturedTrace[]>([])
  const [spans, setSpans] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (s: CaptureSession) => {
    try {
      const r = await listTraces(s)
      setTraces(r.traces)
      setSpans(r.spans)
    } catch (err) {
      setError((err as Error).message)
    }
  }, [])

  useEffect(() => {
    if (!session) return
    const ctrl = new AbortController()
    void refresh(session)
    watch(session, () => void refresh(session), ctrl.signal).catch((err: Error) => {
      if (!ctrl.signal.aborted) setError(err.message)
    })
    return () => ctrl.abort()
  }, [session, refresh])

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      setSession(await startSession())
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    if (session) await endSession(session)
    setSession(null)
    setTraces([])
  }

  return (
    <section className="drawer" aria-label="Live capture">
      <div className="drawer-body">
        {!session ? (
          <div className="drawer-text">
            <h2 className="drawer-label">Capture traces from your own service</h2>
            <p className="drawer-help">
              Start a session and point any OpenTelemetry SDK or collector at it. Traces show up here as they arrive. The
              session and everything sent to it are deleted after 24 hours, or when you end it.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="button" className="primary-button" onClick={start} disabled={busy}>
              <Radio size={15} aria-hidden="true" /> {busy ? 'Starting…' : 'Start a capture session'}
            </button>
          </div>
        ) : (
          <>
            <div className="drawer-text">
              <h2 className="drawer-label">Send traces with these settings</h2>
              <pre className="env" aria-label="Exporter settings">
                {exportVariables(session)}
              </pre>
              <div className="drawer-row">
                <Copy label="Copy settings" text={() => exportVariables(session)} />
                <button type="button" className="quiet-button" onClick={stop}>
                  End session
                </button>
                <span className="drawer-help">
                  {spans} of {session.maxSpans} spans used. Ends{' '}
                  {new Date(session.expiresAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.
                </span>
              </div>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="captured">
              <h3 className="drawer-label">
                Received <span className="live-dot" aria-hidden="true" />
              </h3>
              {traces.length === 0 ? (
                <p className="drawer-help">Waiting for the first span. Send a request through your service.</p>
              ) : (
                <ul>
                  {traces.slice(0, 8).map((t) => (
                    <li key={t.traceId}>
                      <button type="button" className="captured-trace" onClick={() => onOpen(session, t)}>
                        <span className="op">
                          {t.rootService} {t.rootName || '(root not received yet)'}
                        </span>
                        <span className="num">
                          {ms(t.durationMicros)}, {t.spans} spans
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
        <button type="button" className="icon-button drawer-close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
    </section>
  )
}
