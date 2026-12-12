// Durations as people say them: 830 µs, 41.2 ms, 1.24 s.

export function ms(micros: number): string {
  const abs = Math.abs(micros)
  if (abs < 1000) return `${Math.round(micros)} µs`
  if (abs < 10_000) return `${trim((micros / 1000).toFixed(2))} ms`
  if (abs < 1_000_000) return `${trim((micros / 1000).toFixed(abs < 100_000 ? 1 : 0))} ms`
  if (abs < 60_000_000) return `${trim((micros / 1_000_000).toFixed(2))} s`
  const minutes = Math.floor(abs / 60_000_000)
  return `${micros < 0 ? '-' : ''}${minutes} min ${Math.round((abs % 60_000_000) / 1_000_000)} s`
}

const trim = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s)

export function percent(part: number, whole: number): string {
  if (whole <= 0) return '0%'
  const p = (part / whole) * 100
  return p < 1 && p > 0 ? '<1%' : `${Math.round(p)}%`
}

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`

export function list(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}
