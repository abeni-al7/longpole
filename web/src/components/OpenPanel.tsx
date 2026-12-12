import { FileUp, X } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'

interface Props {
  error: string | null
  onRead: (text: string, name: string) => void
  onClose: () => void
}

export function OpenPanel({ error, onRead, onClose }: Props) {
  const [text, setText] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const id = useId()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onRead(text, 'pasted trace')
  }
  return (
    <section className="drawer" aria-label="Open a trace">
      <form className="drawer-body" onSubmit={submit} noValidate>
        <div className="drawer-text">
          <label htmlFor={`${id}-paste`} className="drawer-label">
            Paste a trace
          </label>
          <p className="drawer-help">
            OTLP JSON (a collector's file exporter works too), Jaeger's "Download JSON", or Zipkin v2 JSON. It is read in
            this browser and never uploaded.
          </p>
          <textarea
            id={`${id}-paste`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            rows={6}
            placeholder='{"resourceSpans": [ ... ]}'
            aria-describedby={error ? `${id}-error` : undefined}
          />
          {error && (
            <p className="error" id={`${id}-error`} role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="drawer-actions">
          <button type="submit" className="primary-button" disabled={!text.trim()}>
            Read trace
          </button>
          <button type="button" className="quiet-button" onClick={() => file.current?.click()}>
            <FileUp size={15} aria-hidden="true" /> Choose a file
          </button>
          <input
            ref={file}
            type="file"
            accept=".json,.jsonl,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) onRead(await f.text(), f.name)
              e.target.value = ''
            }}
          />
          <p className="drawer-help">You can also drop a file anywhere on the page.</p>
        </div>
        <button type="button" className="icon-button drawer-close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </form>
    </section>
  )
}
