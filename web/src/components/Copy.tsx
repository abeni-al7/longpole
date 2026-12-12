import { Check, ClipboardCopy } from 'lucide-react'
import { useEffect, useState } from 'react'

// Copies text produced on demand; says so for two seconds.
export function Copy({ label, text, className = 'quiet-button' }: { label: string; text: () => string; className?: string }) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const t = window.setTimeout(() => setDone(false), 2000)
    return () => window.clearTimeout(t)
  }, [done])
  return (
    <button
      type="button"
      className={className}
      onClick={() => navigator.clipboard.writeText(text()).then(() => setDone(true), () => undefined)}
    >
      {done ? <Check size={15} aria-hidden="true" /> : <ClipboardCopy size={15} aria-hidden="true" />}
      <span aria-live="polite">{done ? 'Copied' : label}</span>
    </button>
  )
}
