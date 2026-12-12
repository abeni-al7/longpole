// The capture server: a session's ingest endpoint and the traces sent to it.
// The token lives in sessionStorage for this tab only and travels in a header.

const BASE = (import.meta.env.VITE_LONGPOLE_API as string | undefined)?.replace(/\/$/, '') ?? ''
const KEY = 'longpole.capture'

export interface CaptureSession {
  id: string
  token: string
  ingestUrl: string
  expiresAt: string
  maxSpans: number
}

export interface CapturedTrace {
  traceId: string
  rootName: string
  rootService: string
  spans: number
  durationMicros: number
  lastSeen: string
}

export class CaptureError extends Error {
  override name = 'CaptureError'
}

async function call(path: string, init: RequestInit & { session?: CaptureSession } = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.session) headers.set('Authorization', `Bearer ${init.session.token}`)
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers })
  } catch {
    throw new CaptureError('The capture server could not be reached. It may be waking up; try again in half a minute.')
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new CaptureError(body?.error ?? `The capture server answered ${res.status}.`)
  }
  return res
}

export async function startSession(): Promise<CaptureSession> {
  const session = (await (await call('/api/sessions', { method: 'POST' })).json()) as CaptureSession
  sessionStorage.setItem(KEY, JSON.stringify(session))
  return session
}

export function savedSession(): CaptureSession | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as CaptureSession | null
    return s && new Date(s.expiresAt) > new Date() ? s : null
  } catch {
    return null
  }
}

export async function endSession(session: CaptureSession): Promise<void> {
  sessionStorage.removeItem(KEY)
  await call(`/api/sessions/${session.id}`, { method: 'DELETE', session }).catch(() => undefined)
}

export async function listTraces(session: CaptureSession): Promise<{ traces: CapturedTrace[]; spans: number }> {
  return (await call(`/api/sessions/${session.id}/traces`, { session })).json()
}

export async function fetchTrace(session: CaptureSession, traceId: string): Promise<string> {
  return (await call(`/api/sessions/${session.id}/traces/${traceId}`, { session })).text()
}

// Server-Sent Events read with fetch, so the token stays in a header. Calls
// onSpans whenever spans arrive; resolves when the stream ends.
export async function watch(session: CaptureSession, onSpans: () => void, signal: AbortSignal): Promise<void> {
  const res = await call(`/api/sessions/${session.id}/events`, { session, signal })
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return
    buffer += value
    let cut: number
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const event = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      if (/^event: spans$/m.test(event)) onSpans()
      if (/^event: ended$/m.test(event)) return
    }
  }
}

export function exportVariables(session: CaptureSession): string {
  return [
    `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=${session.ingestUrl}`,
    `OTEL_EXPORTER_OTLP_TRACES_HEADERS=Authorization=Bearer ${session.token}`,
    'OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/protobuf',
  ].join('\n')
}
