import { describe, expect, it } from 'vitest'
import { ticks } from '../src/lib/ticks'
import { serviceColours } from '../src/lib/services'

describe('ticks', () => {
  it('picks round steps that cover the trace', () => {
    expect(ticks(405_000)).toEqual([0, 100_000, 200_000, 300_000, 400_000])
    expect(ticks(12_000)).toEqual([0, 2_000, 4_000, 6_000, 8_000, 10_000, 12_000])
    expect(ticks(0)).toEqual([0])
  })
})

describe('service colours', () => {
  it('gives each service one colour, in order of first appearance', () => {
    const c = serviceColours(['storefront', 'payments', 'storefront', 'shipping'])
    expect([...c.keys()]).toEqual(['storefront', 'payments', 'shipping'])
    expect(new Set(c.values()).size).toBe(3)
  })
})
