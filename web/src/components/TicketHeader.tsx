import { RotateCcw } from 'lucide-react'
import { ms, percent, type ServiceShare } from '@longpole/core'

interface Props {
  title: string
  total: number
  // Present while a what-if is applied.
  after: { total: number; label: string; moved: string | null } | null
  services: ServiceShare[]
  colours: Map<string, string>
  spans: number
  source: string
  onReset: () => void
}

export function TicketHeader({ title, total, after, services, colours, spans, source, onReset }: Props) {
  const shown = after?.total ?? total
  const saved = total - shown
  return (
    <header className="ticket" aria-live="polite">
      <div className="ticket-main">
        <p className="ticket-source">{source}</p>
        <h1 className="ticket-title">
          <span className="ticket-op">{title}</span>
          <span className="ticket-time">
            {after ? (
              <>
                <s>{ms(total)}</s>
                <span className="arrow" aria-hidden="true">
                  to
                </span>
                <span className="after">{ms(shown)}</span>
              </>
            ) : (
              ms(total)
            )}
          </span>
        </h1>
        {after ? (
          <p className="ticket-line">
            <strong>
              {saved > 0.5 ? `${ms(saved)} faster (${percent(saved, total)})` : 'No faster'}
            </strong>{' '}
            if {after.label}.{' '}
            {after.moved ? `The long pole moves to ${after.moved}.` : saved > 0.5 ? 'The long pole stays on the same chain.' : 'Something else still holds the request up.'}{' '}
            <button type="button" className="link-button" onClick={onReset}>
              <RotateCcw size={14} aria-hidden="true" /> Reset
            </button>
          </p>
        ) : (
          <p className="ticket-line">
            {spans} spans. The red chain is what the request waited on; amber shows how long other work sat ready before anyone needed it.
          </p>
        )}
      </div>
      <div className="pole-bar" aria-label="Time on the critical path by service">
        <div className="pole-bar-track">
          {services.map((s) => (
            <span
              key={s.service}
              className="pole-piece"
              style={{ flexGrow: s.micros, background: colours.get(s.service) ?? 'var(--bar)' }}
              title={`${s.service}: ${ms(s.micros)}`}
            />
          ))}
        </div>
        <ul className="pole-legend">
          {services.slice(0, 5).map((s) => (
            <li key={s.service}>
              <span className="station" style={{ background: colours.get(s.service) ?? 'var(--bar)' }} aria-hidden="true" />
              {s.service} <span className="num">{ms(s.micros)}</span>
            </li>
          ))}
        </ul>
      </div>
    </header>
  )
}
