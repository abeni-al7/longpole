import { CircleAlert, RefreshCw, Repeat2, Timer, Waypoints } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import {
  displayName,
  ms,
  pathTotal,
  percent,
  selfTime,
  type Analysis,
  combine,
  type Finding,
  type FindingKind,
  type WhatIf,
} from '@longpole/core'
import { Copy } from './Copy'
import type { View } from './Waterfall'

export type Tab = 'findings' | 'span' | 'services'

interface Props {
  analysis: Analysis
  view: View
  tab: Tab
  onTab: (tab: Tab) => void
  selected: number | null
  finding: number | null
  onFinding: (i: number) => void
  faster: number
  onFaster: (pct: number) => void
  colours: Map<string, string>
  // The what-if applied now, and which finding it came from, if any.
  whatIf: WhatIf | null
  applied: number | null
  summary: () => string
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'findings', label: 'Findings' },
  { id: 'span', label: 'Span' },
  { id: 'services', label: 'Services' },
]

export function Inspector(props: Props) {
  const { tab, onTab, analysis } = props
  return (
    <aside className="expo" aria-label="Inspector">
      <div className="tabs" role="tablist" aria-label="Inspector">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className="tab"
            onClick={() => onTab(t.id)}
          >
            {t.label}
            {t.id === 'findings' && <span className="tab-count">{analysis.findings.length}</span>}
          </button>
        ))}
      </div>
      <div className="tab-panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'findings' && <Findings {...props} />}
        {tab === 'span' && <SpanPanel {...props} />}
        {tab === 'services' && <Services {...props} />}
      </div>
    </aside>
  )
}

const KIND: Record<FindingKind, { icon: ReactNode; word: string }> = {
  retry: { icon: <RefreshCw size={16} />, word: 'Retry' },
  repeated: { icon: <Repeat2 size={16} />, word: 'Repeated' },
  sequential: { icon: <Waypoints size={16} />, word: 'One after another' },
  'own-work': { icon: <Timer size={16} />, word: 'Own work' },
  error: { icon: <CircleAlert size={16} />, word: 'Error' },
}

function Findings({ analysis, view, finding, onFinding, summary, whatIf, applied }: Props) {
  const { findings, model } = analysis
  // While a what-if is applied, every other finding is measured on top of it.
  const total = whatIf ? pathTotal(model, whatIf) : analysis.total
  const savings = useMemo(
    () =>
      findings.map((f, i) => {
        if (!whatIf || i === applied) return f.saving
        if (!f.whatIf) return 0
        return Math.max(0, total - pathTotal(model, combine(whatIf, f.whatIf)))
      }),
    [findings, model, whatIf, applied, total],
  )
  return (
    <div className="findings">
      {findings.length === 0 ? (
        <p className="empty">
          Nothing on the critical path looks avoidable from the trace alone. The biggest pieces of the path are under Services.
        </p>
      ) : (
        <ol className="finding-list" aria-label="Findings, biggest saving first; j and k move between them">
          {findings.map((f, i) => {
            const isApplied = whatIf !== null && i === applied
            const offPath = !isApplied && f.kind !== 'error' && f.spans.every((s) => !view.path.onPath.has(s))
            const saving = savings[i]!
            return (
              <li key={i}>
                <button
                  type="button"
                  className={`finding${finding === i ? ' is-open' : ''}${offPath || (whatIf && !isApplied && saving < 0.5 && f.saving > 0) ? ' is-moot' : ''}`}
                  aria-expanded={finding === i}
                  onClick={() => onFinding(i)}
                >
                  <span className="finding-head">
                    <span className={`finding-icon kind-${f.kind}`} title={KIND[f.kind].word}>
                      {KIND[f.kind].icon}
                      <span className="visually-hidden">{KIND[f.kind].word}:</span>
                    </span>
                    <span className="finding-title">{f.title}</span>
                    {isApplied ? (
                      <span className="applied">Applied</span>
                    ) : (
                      f.saving > 0 && (
                        <span className="saving">
                          <span className="num">{ms(saving)}</span>{' '}
                          <span className="saving-share">{percent(saving, total)}</span>
                        </span>
                      )
                    )}
                  </span>
                  {whatIf && !isApplied && f.saving > 0 && Math.abs(saving - f.saving) > Math.max(1000, f.saving * 0.1) && (
                    <span className="finding-note">
                      {saving < 0.5 ? 'Saves nothing more on top of the change shown.' : `${ms(f.saving)} on its own; ${ms(saving)} on top of the change shown.`}
                    </span>
                  )}
                  {finding === i && <FindingDetail finding={f} analysis={analysis} />}
                </button>
              </li>
            )
          })}
        </ol>
      )}
      <div className="findings-foot">
        <p className="assumption">
          Savings are estimated by replaying the trace with the fix applied, assuming each call waited only for the calls
          that finished before it started.
        </p>
        <Copy label="Copy summary as Markdown" text={summary} />
      </div>
    </div>
  )
}

function FindingDetail({ finding, analysis }: { finding: Finding; analysis: Analysis }) {
  return (
    <span className="finding-detail">
      <span>{finding.detail}</span>
      {finding.spans.length > 1 && (
        <span className="finding-spans">
          {finding.spans.slice(0, 6).map((s) => (
            <span key={s} className="chip">
              {displayName(analysis.model.nodes[s]!.span)}
            </span>
          ))}
          {finding.spans.length > 6 && <span className="chip chip-more">and {finding.spans.length - 6} more</span>}
        </span>
      )}
    </span>
  )
}

function SpanPanel({ analysis, view, selected, faster, onFaster, colours }: Props) {
  const { model, total } = analysis
  const i = selected ?? 0
  const node = model.nodes[i]!
  const span = node.span
  const leaf = model.plan.waited[i]!.length === 0
  const own = selfTime(model, i)
  const ownOnPath = analysis.path.own.get(i) ?? 0
  const ceiling = useMemo(() => total - pathTotal(model, { scale: new Map([[i, 0]]) }), [model, total, i])
  const critical = view.path.onPath.has(i)
  const slack = view.slack[i]!
  const attributes = Object.entries(span.attributes)

  return (
    <div className="span-panel">
      <div className="span-head">
        <span className="station station-lg" style={{ background: colours.get(span.service) ?? 'var(--bar)' }} aria-hidden="true" />
        <div>
          <h2 className="span-name">{displayName(span)}</h2>
          <p className="span-service">{span.service ? `in ${span.service}` : 'the whole trace'}</p>
        </div>
      </div>
      <p className={`span-status${critical ? ' is-critical' : ''}`}>
        {node.detached
          ? 'The request did not wait for this span; it kept running after its parent finished.'
          : critical
            ? 'On the critical path: the request waited on it.'
            : `Not on the critical path. It could have taken ${ms(slack)} longer without slowing the request.`}
        {span.error && ` It failed${span.statusMessage ? `: ${span.statusMessage}` : ''}.`}
        {node.skewed && ' Its times disagree slightly with its parent’s (clock skew), so it is read inside the parent.'}
      </p>

      <dl className="facts">
        <div>
          <dt>Duration</dt>
          <dd className="num">{ms(span.end - span.start)}</dd>
        </div>
        <div>
          <dt>Starts at</dt>
          <dd className="num">{ms(span.start)}</dd>
        </div>
        <div>
          <dt>{leaf ? 'All its own work' : 'Own work, not in calls'}</dt>
          <dd className="num">{ms(own)}</dd>
        </div>
        <div>
          <dt>Most a fix can save</dt>
          <dd className="num">{ceiling > 0.5 ? ms(ceiling) : 'nothing'}</dd>
        </div>
      </dl>

      {!node.detached && !(i === 0 && model.tree.syntheticRoot) ? (
        <div className="whatif">
          <label className="whatif-label" htmlFor="faster">
            What if {leaf ? 'it' : 'its own work'} were faster?
          </label>
          <div className="whatif-control">
            <input
              id="faster"
              type="range"
              min={0}
              max={100}
              step={5}
              value={faster}
              onChange={(e) => onFaster(Number(e.target.value))}
              aria-valuetext={`${faster}% faster`}
            />
            <output htmlFor="faster" className="num">
              {faster === 100 ? 'instant' : `${faster}% faster`}
            </output>
          </div>
          <div className="whatif-quick">
            {[25, 50, 100].map((p) => (
              <button key={p} type="button" className="quiet-button" aria-pressed={faster === p} onClick={() => onFaster(p)}>
                {p === 100 ? 'Instant' : `${p}%`}
              </button>
            ))}
          </div>
          <p className="whatif-note">
            {leaf
              ? 'Shortens this span; everything that waited for it moves earlier.'
              : `Shortens the ${ms(own)} it spends outside its calls; the calls keep their own times.`}{' '}
            {ownOnPath > 0 && `${ms(ownOnPath)} of its own time is on the critical path.`}
          </p>
        </div>
      ) : null}

      {attributes.length > 0 && (
        <section className="attributes" aria-label="Attributes">
          <h3>Attributes</h3>
          <dl>
            {attributes.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{String(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {span.events.length > 0 && (
        <section className="attributes" aria-label="Events">
          <h3>Events</h3>
          <dl>
            {span.events.map((e, n) => (
              <div key={n}>
                <dt className="num">{ms(e.time - span.start)}</dt>
                <dd>{e.name}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}

function Services({ analysis, view, colours }: Props) {
  const { model } = analysis
  const shares = useMemo(() => {
    const by = new Map<string, number>()
    for (const [i, own] of ownFrom(view)) {
      const service = model.nodes[i]!.span.service
      if (service) by.set(service, (by.get(service) ?? 0) + own)
    }
    return [...by].map(([service, micros]) => ({ service, micros }))
  }, [model, view])
  const counts = useMemo(() => {
    const by = new Map<string, { spans: number; errors: number }>()
    for (const n of model.nodes) {
      if (!n.span.service) continue
      const c = by.get(n.span.service) ?? { spans: 0, errors: 0 }
      c.spans++
      if (n.span.error) c.errors++
      by.set(n.span.service, c)
    }
    return by
  }, [model])
  const totalOnPath = shares.reduce((sum, s) => sum + s.micros, 0)
  const services = [...counts.keys()].sort(
    (a, b) => (shares.find((s) => s.service === b)?.micros ?? 0) - (shares.find((s) => s.service === a)?.micros ?? 0),
  )
  return (
    <table className="services">
      <caption>Time each service spent on the critical path</caption>
      <thead>
        <tr>
          <th scope="col">Service</th>
          <th scope="col">On the path</th>
          <th scope="col" className="right">
            Spans
          </th>
        </tr>
      </thead>
      <tbody>
        {services.map((s) => {
          const micros = shares.find((x) => x.service === s)?.micros ?? 0
          const c = counts.get(s)!
          return (
            <tr key={s}>
              <th scope="row">
                <span className="station" style={{ background: colours.get(s) }} aria-hidden="true" /> {s}
              </th>
              <td>
                <span className="share">
                  <span className="share-bar" style={{ width: `${totalOnPath ? (micros / totalOnPath) * 100 : 0}%` }} />
                  <span className="num">{micros > 0 ? ms(micros) : 'none'}</span>
                </span>
              </td>
              <td className="right num">
                {c.spans}
                {c.errors > 0 && <span className="err-count"> ({c.errors} failed)</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function ownFrom(view: View): Map<number, number> {
  const own = new Map<number, number>()
  for (const s of view.path.segments) own.set(s.node, (own.get(s.node) ?? 0) + (s.end - s.start))
  return own
}
