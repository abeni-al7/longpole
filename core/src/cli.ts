#!/usr/bin/env node
// longpole <trace.json>: the critical path and findings for a trace file, for CI
// logs and quick checks. Prints Markdown with --markdown.

import { readFileSync } from 'node:fs'
import { analyze } from './analyze.ts'
import { spanLabel } from './findings.ts'
import { ms, percent } from './format.ts'
import { TraceError } from './model.ts'
import { readTraces } from './read/index.ts'
import { summaryMarkdown } from './summary.ts'

function main(argv: string[]): number {
  const markdown = argv.includes('--markdown')
  const files = argv.filter((a) => !a.startsWith('--'))
  if (files.length !== 1) {
    console.error('usage: longpole [--markdown] <trace.json>')
    return 2
  }
  try {
    const { traces } = readTraces(readFileSync(files[0]!, 'utf8'))
    const a = analyze(traces[0]!)
    if (markdown) {
      console.log(summaryMarkdown(a))
      return 0
    }
    console.log(`${spanLabel(a.model, 0)}: ${ms(a.total)}, ${a.model.nodes.length} spans`)
    console.log('\nCritical path:')
    for (const s of a.path.segments) {
      console.log(`  ${ms(s.start).padStart(9)}  ${ms(s.end - s.start).padStart(9)}  ${spanLabel(a.model, s.node)}`)
    }
    console.log('\nFindings:')
    if (!a.findings.length) console.log('  none')
    for (const f of a.findings) {
      console.log(`  ${f.title}${f.saving > 0 ? ` (saves ${ms(f.saving)}, ${percent(f.saving, a.total)})` : ''}`)
    }
    if (traces.length > 1) console.log(`\nThe file holds ${traces.length} traces; this is the largest.`)
    return 0
  } catch (err) {
    if (err instanceof TraceError || (err as NodeJS.ErrnoException).code === 'ENOENT') {
      console.error(`longpole: ${(err as Error).message}`)
      return 2
    }
    throw err
  }
}

process.exitCode = main(process.argv.slice(2))
