import { FolderOpen, Radio } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  analyze,
  ms,
  readTraces,
  runWhatIf,
  spanLabel,
  summaryMarkdown,
  TraceError,
  type Analysis,
  type Finding,
  type Trace,
  type WhatIf,
} from '@longpole/core'
import { CapturePanel } from './components/CapturePanel'
import { Inspector, type Tab } from './components/Inspector'
import { Logo } from './components/Logo'
import { OpenPanel } from './components/OpenPanel'
import { TicketHeader } from './components/TicketHeader'
import { Waterfall, type View } from './components/Waterfall'
import { fetchTrace, type CaptureSession, type CapturedTrace } from './lib/capture'
import { EXAMPLES, exampleById } from './lib/examples'
import { serviceColours } from './lib/services'

type Source = { kind: 'example'; id: string } | { kind: 'file'; name: string } | { kind: 'live'; name: string }

interface Loaded {
  traces: Trace[]
  index: number
  source: Source
}

type Scenario = { kind: 'span'; node: number; pct: number } | { kind: 'finding'; index: number } | null

function load(text: string, source: Source): Loaded {
  return { traces: readTraces(text).traces, index: 0, source }
}

function initial(): Loaded {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('example')
  const example = exampleById(fromHash ?? '') ?? EXAMPLES[0]!
  return load(example.text, { kind: 'example', id: example.id })
}

const FINDING_WORDS: Record<Finding['kind'], (label: string) => string> = {
  retry: () => 'the failed attempts and the pauses before each retry were gone',
  repeated: () => 'the repeated calls were one batched call',
  sequential: () => 'those calls started together',
  'own-work': (label) => `${label} did its own work instantly`,
  error: () => '',
}

export function App() {
  const [loaded, setLoaded] = useState<Loaded>(initial)
  const [drawer, setDrawer] = useState<'open' | 'capture' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('findings')
  const [finding, setFinding] = useState<number | null>(null)
  const [scenario, setScenario] = useState<Scenario>(null)

  const trace = loaded.traces[loaded.index]!
  const analysis: Analysis = useMemo(() => analyze(trace), [trace])
  const [selected, setSelected] = useState<number | null>(null)

  useEffect(() => {
    setScenario(null)
    setFinding(null)
    setSelected(null)
  }, [analysis])

  const colours = useMemo(
    () => serviceColours(analysis.model.nodes.map((n) => n.span.service).filter(Boolean)),
    [analysis],
  )

  const whatIf: WhatIf | null = useMemo(() => {
    if (!scenario) return null
    if (scenario.kind === 'span') {
      return scenario.pct > 0 ? { scale: new Map([[scenario.node, 1 - scenario.pct / 100]]) } : null
    }
    return analysis.findings[scenario.index]?.whatIf ?? null
  }, [scenario, analysis])

  const result = useMemo(() => (whatIf ? runWhatIf(analysis, whatIf) : null), [analysis, whatIf])
  const view: View = result ?? { times: analysis.times, path: analysis.path, slack: analysis.slack }

  const after = useMemo(() => {
    if (!result || !scenario) return null
    const label = (i: number) => spanLabel(analysis.model, i)
    let words: string
    if (scenario.kind === 'span') {
      const leaf = analysis.model.plan.waited[scenario.node]!.length === 0
      const what = leaf ? label(scenario.node) : `${label(scenario.node)}'s own work`
      words = scenario.pct === 100 ? `${what} took no time` : `${what} took ${scenario.pct}% less time`
    } else {
      const f = analysis.findings[scenario.index]!
      words = FINDING_WORDS[f.kind](label(f.spans[0]!))
    }
    // Name the span that now holds the request up the most, among those that joined.
    const joined = [...result.joined].sort((a, b) => (result.path.own.get(b) ?? 0) - (result.path.own.get(a) ?? 0))
    const moved = joined.length && (result.path.own.get(joined[0]!) ?? 0) > 0 ? label(joined[0]!) : null
    return { total: result.total, label: words, moved }
  }, [result, scenario, analysis])

  // Spans a what-if takes away, with everything they called.
  const removed = useMemo(() => {
    const out = new Set<number>()
    const stack = [...(whatIf?.remove ?? [])]
    while (stack.length) {
      const i = stack.pop()!
      out.add(i)
      for (const c of analysis.model.nodes[i]!.children) stack.push(analysis.model.index.get(c)!)
    }
    return out
  }, [whatIf, analysis])

  const highlight = useMemo(() => {
    const f = finding !== null ? analysis.findings[finding] : null
    return new Set(f ? f.spans : [])
  }, [finding, analysis])

  const read = useCallback((text: string, source: Source) => {
    try {
      setLoaded(load(text, source))
      setError(null)
      setDrawer(null)
      if (source.kind !== 'example') history.replaceState(null, '', window.location.pathname)
      return true
    } catch (err) {
      setError(err instanceof TraceError ? err.message : `This file could not be read: ${(err as Error).message}`)
      setDrawer('open')
      return false
    }
  }, [])

  const openExample = (id: string) => {
    const example = exampleById(id)
    if (!example) return
    read(example.text, { kind: 'example', id })
    history.replaceState(null, '', `#example=${id}`)
  }

  const openCaptured = async (session: CaptureSession, t: CapturedTrace) => {
    try {
      read(await fetchTrace(session, t.traceId), { kind: 'live', name: `${t.rootService} ${t.rootName}` })
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const chooseFinding = useCallback(
    (i: number) => {
      if (finding === i) {
        setFinding(null)
        setScenario(null)
        return
      }
      const f = analysis.findings[i]!
      setFinding(i)
      setSelected(f.spans[0]!)
      setScenario(f.whatIf ? { kind: 'finding', index: i } : null)
    },
    [finding, analysis],
  )

  const selectSpan = (node: number) => {
    setSelected(node)
    if (scenario?.kind === 'span' && scenario.node !== node) setScenario(null)
  }

  // j and k step through findings; Escape puts the trace back as recorded.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return
      const count = analysis.findings.length
      if ((e.key === 'j' || e.key === 'k') && count) {
        e.preventDefault()
        setTab('findings')
        const next = finding === null ? 0 : (finding + (e.key === 'j' ? 1 : count - 1)) % count
        chooseFinding(next)
      } else if (e.key === 'Escape') {
        setScenario(null)
        setFinding(null)
        setDrawer(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [analysis, finding, chooseFinding])

  // Drop a trace file anywhere on the page.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const drop = async (e: DragEvent) => {
      const file = e.dataTransfer?.files[0]
      if (!file) return
      e.preventDefault()
      read(await file.text(), { kind: 'file', name: file.name })
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [read])

  const source = loaded.source
  const example = source.kind === 'example' ? exampleById(source.id) : undefined
  const sourceText = example
    ? `Example: ${example.title}. ${example.note}`
    : source.kind === 'live'
      ? `Captured live: ${source.name}.`
      : source.kind === 'file'
        ? `From ${source.name}.`
        : ''

  return (
    <div className="app">
      <nav className="steel-rail" aria-label="Longpole">
        <a className="wordmark" href="#example=slow-checkout" onClick={() => openExample('slow-checkout')}>
          <Logo />
          Longpole
        </a>
        <div className="rail-actions">
          <button
            type="button"
            className="rail-button"
            aria-expanded={drawer === 'open'}
            onClick={() => setDrawer(drawer === 'open' ? null : 'open')}
          >
            <FolderOpen size={16} aria-hidden="true" /> Open trace
          </button>
          <label className="rail-select">
            <span className="visually-hidden">Open an example</span>
            <select value={example?.id ?? ''} onChange={(e) => e.target.value && openExample(e.target.value)}>
              <option value="" disabled>
                Examples
              </option>
              {EXAMPLES.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="rail-button"
            aria-expanded={drawer === 'capture'}
            onClick={() => setDrawer(drawer === 'capture' ? null : 'capture')}
          >
            <Radio size={16} aria-hidden="true" /> Live capture
          </button>
        </div>
      </nav>

      {drawer === 'open' && <OpenPanel error={error} onRead={(text, name) => read(text, { kind: 'file', name })} onClose={() => setDrawer(null)} />}
      {drawer === 'capture' && <CapturePanel onOpen={openCaptured} onClose={() => setDrawer(null)} />}

      <TicketHeader
        title={spanLabel(analysis.model, 0)}
        total={analysis.total}
        after={after}
        services={result ? servicesFrom(analysis, result.path.own) : analysis.services}
        colours={colours}
        verdict={verdictFor(analysis)}
        source={sourceText}
        onReset={() => {
          setScenario(null)
          setFinding(null)
        }}
      />
      {loaded.traces.length > 1 && (
        <p className="trace-picker">
          <label>
            This file holds {loaded.traces.length} traces. Showing{' '}
            <select value={loaded.index} onChange={(e) => setLoaded({ ...loaded, index: Number(e.target.value) })}>
              {loaded.traces.map((t, i) => (
                <option key={t.id} value={i}>
                  {t.id.slice(0, 8)} ({t.spans.length} spans)
                </option>
              ))}
            </select>
          </label>
        </p>
      )}

      <main className="pass">
        <Waterfall
          analysis={analysis}
          view={view}
          ghost={result ? analysis.times : null}
          removed={removed}
          selected={selected}
          highlight={highlight}
          colours={colours}
          onSelect={selectSpan}
          onOpen={(i) => {
            selectSpan(i)
            setTab('span')
          }}
        />
        <Inspector
          analysis={analysis}
          view={view}
          tab={tab}
          onTab={setTab}
          selected={selected}
          finding={finding}
          onFinding={chooseFinding}
          faster={scenario?.kind === 'span' && scenario.node === selected ? scenario.pct : 0}
          onFaster={(pct) => {
            if (selected === null) return
            setFinding(null)
            setScenario({ kind: 'span', node: selected, pct })
          }}
          colours={colours}
          whatIf={whatIf}
          applied={scenario?.kind === 'finding' ? scenario.index : null}
          summary={() => summaryMarkdown(analysis)}
        />
      </main>
    </div>
  )
}

// One line: what the request mostly waited on. The pauses before retries are named
// on their own rather than counted as the calling span's work.
function verdictFor(analysis: Analysis): string {
  const { model, path, findings } = analysis
  const spans = model.nodes.length - (model.tree.syntheticRoot ? 1 : 0)
  const own = new Map(path.own)
  let pauses = 0
  for (const f of findings) {
    if (f.kind !== 'retry') continue
    for (const c of f.whatIf?.noGap ?? []) {
      const parent = model.index.get(model.nodes[c]!.parent!)!
      const cut = Math.min(model.plan.gap[c]!, own.get(parent) ?? 0)
      own.set(parent, (own.get(parent) ?? 0) - cut)
      pauses += cut
    }
  }
  const items = [...own].filter(([, t]) => t > 0).map(([i, t]) => ({ text: spanLabel(model, i), t }))
  if (pauses > 0) items.push({ text: 'pauses before retrying', t: pauses })
  const top = items.sort((a, b) => b.t - a.t).slice(0, 2)
  if (!top.length) return `${spans} spans, none of them on a critical path.`
  // A failed call shows up as a failed client span with failed spans inside it;
  // count it once, at the outermost.
  const failed = [...path.onPath].filter((i) => model.nodes[i]!.span.error && !model.nodes[i]!.parent?.span.error).length
  return `Mostly waiting on ${top.map((x) => `${x.text} (${ms(x.t)})`).join(', then ')}. ${spans} spans${failed ? `; ${failed === 1 ? 'one call' : `${failed} calls`} on the path failed` : ''}.`
}

function servicesFrom(analysis: Analysis, own: Map<number, number>) {
  const by = new Map<string, number>()
  for (const [i, micros] of own) {
    const service = analysis.model.nodes[i]!.span.service
    if (service) by.set(service, (by.get(service) ?? 0) + micros)
  }
  return [...by].map(([service, micros]) => ({ service, micros })).sort((a, b) => b.micros - a.micros)
}
