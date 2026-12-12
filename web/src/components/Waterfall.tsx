import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { displayName, ms, type Analysis, type Segment, type Times } from '@longpole/core'
import { ticks } from '../lib/ticks'

export interface View {
  times: Times
  path: { segments: Segment[]; onPath: Set<number> }
  slack: Float64Array
}

interface Props {
  analysis: Analysis
  view: View
  // Present while a what-if is applied: where every span was before it.
  ghost: Times | null
  removed: ReadonlySet<number>
  selected: number | null
  highlight: ReadonlySet<number>
  colours: Map<string, string>
  onSelect: (node: number) => void
  onOpen: (node: number) => void
}

const ROW = 30
const OVERSCAN = 12

export function Waterfall({ analysis, view, ghost, removed, selected, highlight, colours, onSelect, onOpen }: Props) {
  const { model } = analysis
  const nodes = model.nodes
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  useEffect(() => setCollapsed(new Set()), [analysis])

  // Rows in depth-first order, skipping everything under a collapsed span.
  const rows = useMemo(() => {
    const out: number[] = []
    let skipBelow = Infinity
    for (let i = 0; i < nodes.length; i++) {
      const depth = nodes[i]!.depth
      if (depth > skipBelow) continue
      skipBelow = collapsed.has(i) ? depth : Infinity
      out.push(i)
    }
    return out
  }, [nodes, collapsed])

  // The axis covers every span, including work that outlived the request, and
  // stays fixed during a what-if so faster spans visibly move left.
  const domain = useMemo(() => {
    let end = 0
    for (let i = 0; i < nodes.length; i++) end = Math.max(end, analysis.times.end[i]!)
    return Math.max(end, 1)
  }, [analysis, nodes])
  const x = (t: number) => `${(t / domain) * 100}%`
  const w = (a: number, b: number) => `max(2px, ${((b - a) / domain) * 100}%)`

  const anySlack = useMemo(() => view.slack.some((v, i) => v > 0.5 && !nodes[i]!.detached), [view, nodes])

  const own = useMemo(() => {
    const by = new Map<number, Segment[]>()
    for (const s of view.path.segments) by.set(s.node, [...(by.get(s.node) ?? []), s])
    return by
  }, [view])

  const scroller = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [height, setHeight] = useState(600)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeight(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN)
  const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN)

  // Keep the selected row in view when it changes from outside (a finding).
  useEffect(() => {
    const el = scroller.current
    const pos = selected === null ? -1 : rows.indexOf(selected)
    if (!el || pos < 0) return
    const top = pos * ROW
    if (top < el.scrollTop || top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = Math.max(0, top - el.clientHeight / 3)
  }, [selected, rows])

  const toggle = (i: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })

  const onKeyDown = (e: KeyboardEvent) => {
    const pos = selected === null ? -1 : rows.indexOf(selected)
    const move = (to: number) => {
      e.preventDefault()
      const target = rows[Math.max(0, Math.min(rows.length - 1, to))]
      if (target !== undefined) onSelect(target)
    }
    if (e.key === 'ArrowDown') move(pos + 1)
    else if (e.key === 'ArrowUp') move(pos - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(rows.length - 1)
    else if (e.key === 'PageDown') move(pos + 15)
    else if (e.key === 'PageUp') move(pos - 15)
    else if (selected !== null && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const hasKids = nodes[selected]!.children.length > 0
      const isCollapsed = collapsed.has(selected)
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (hasKids && !isCollapsed) toggle(selected)
        else if (nodes[selected]!.parent) onSelect(model.index.get(nodes[selected]!.parent!)!)
      } else if (hasKids && isCollapsed) {
        e.preventDefault()
        toggle(selected)
      }
    } else if (e.key === 'Enter' && selected !== null) {
      e.preventDefault()
      onOpen(selected)
    }
  }

  return (
    <section className="rail-panel" aria-label="Waterfall">
      <div className="axis" aria-hidden="true">
        <span className="axis-label">
          Span
          <span className="key">
            <span className="key-red" /> waited on
            {anySlack && (
              <>
                <span className="key-lamp" /> could wait
              </>
            )}
          </span>
        </span>
        <span className="axis-track">
          {ticks(domain).map((t) => (
            <span key={t} className="tick" style={{ left: x(t) }}>
              {t === 0 ? '0' : ms(t)}
            </span>
          ))}
        </span>
      </div>
      <div
        ref={scroller}
        className="rows"
        role="tree"
        aria-label={`${rows.length} spans; arrow keys move, left and right fold, Enter opens`}
        aria-activedescendant={selected !== null ? `span-${selected}` : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div className="rows-inner" style={{ height: rows.length * ROW }}>
          {rows.slice(first, last).map((i, k) => {
            const node = nodes[i]!
            const span = node.span
            const start = view.times.start[i]!
            const end = view.times.end[i]!
            const critical = view.path.onPath.has(i)
            const slack = view.slack[i]!
            const moved = ghost !== null && (Math.abs(ghost.start[i]! - start) > 0.5 || Math.abs(ghost.end[i]! - end) > 0.5)
            const kids = node.children.length > 0
            const gone = removed.has(i)
            return (
              <div
                key={i}
                id={`span-${i}`}
                role="treeitem"
                aria-level={node.depth + 1}
                aria-selected={selected === i}
                aria-expanded={kids ? !collapsed.has(i) : undefined}
                aria-label={`${span.service} ${displayName(span)}, ${gone ? 'removed in this what-if' : ms(end - start)}${critical ? ', on the critical path' : ''}${span.error ? ', failed' : ''}`}
                className={`row${critical ? ' is-critical' : ''}${gone ? ' is-gone' : ''}${selected === i ? ' is-selected' : ''}${highlight.has(i) ? ' is-highlight' : ''}`}
                style={{ top: (first + k) * ROW }}
                onClick={() => onSelect(i)}
                onDoubleClick={() => onOpen(i)}
              >
                <span className="gutter" aria-hidden="true">
                  {critical && <span className="pole-mark" />}
                </span>
                <span className="name" style={{ paddingLeft: `calc(${Math.min(node.depth, 14)} * var(--indent))` }}>
                  {kids ? (
                    <button
                      type="button"
                      className="fold"
                      tabIndex={-1}
                      aria-label={collapsed.has(i) ? 'Show calls inside' : 'Hide calls inside'}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggle(i)
                      }}
                    >
                      {collapsed.has(i) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                  ) : (
                    <span className="fold-space" />
                  )}
                  <span className="station" style={{ background: colours.get(span.service) ?? 'var(--bar)' }} title={span.service} />
                  <span className="op">{displayName(span)}</span>
                  <span className="dur">{gone ? 'removed' : ms(end - start)}</span>
                </span>
                <span className="track">
                  {moved && (
                    <span className="ghost" style={{ left: x(ghost!.start[i]!), width: w(ghost!.start[i]!, ghost!.end[i]!) }} />
                  )}
                  {!gone && (
                  <span
                    className={`bar${critical ? ' on-path' : ''}${span.error ? ' is-error' : ''}${node.detached ? ' is-detached' : ''}`}
                    style={{ left: x(start), width: w(start, end) }}
                  >
                    {critical &&
                      (own.get(i) ?? []).map((s, n) => (
                        <span
                          key={n}
                          className="own"
                          style={{ left: `${((s.start - start) / Math.max(end - start, 1e-9)) * 100}%`, width: `${((s.end - s.start) / Math.max(end - start, 1e-9)) * 100}%` }}
                        />
                      ))}
                  </span>
                  )}
                  {slack > 0.5 && !node.detached && (
                    <span className="lamp" style={{ left: x(end), width: w(end, end + slack) }} />
                  )}
                  {!gone && !span.error && !node.detached && (
                    <span className="dur-track" style={end / domain > 0.8 ? { right: `calc(${100 - (start / domain) * 100}% + 4px)` } : { left: `calc(${x(end)} + 4px)` }}>
                      {ms(end - start)}
                    </span>
                  )}
                  {!gone && (span.error || node.detached) && (
                    <span
                      className={`flag${span.error ? '' : ' flag-quiet'}`}
                      // Inside a wide bar, after a short one, or before one near the right edge.
                      style={
                        (end - start) / domain > 0.15
                          ? { left: `calc(${x(start)} + 6px)` }
                          : end / domain > 0.8
                            ? { right: `calc(${100 - (start / domain) * 100}% + 6px)` }
                            : { left: `calc(${x(end)} + 6px)` }
                      }
                    >
                      {span.error ? 'Error' : 'not awaited'}
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
