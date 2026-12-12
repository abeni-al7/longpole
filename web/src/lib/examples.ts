// Traces bundled with the site, recorded from the demo shop in examples/shop.

import slow from '../examples/slow-checkout.json?raw'
import fast from '../examples/fast-checkout.json?raw'

export interface Example {
  id: string
  title: string
  note: string
  text: string
}

export const EXAMPLES: Example[] = [
  {
    id: 'slow-checkout',
    title: 'Slow checkout',
    note: 'Recorded from the demo shop: a query per cart line, two calls made one after the other, and a card payment that fails once.',
    text: slow,
  },
  {
    id: 'fast-checkout',
    title: 'Fixed checkout',
    note: 'The same checkout with one query for the cart and the two calls made together.',
    text: fast,
  },
]

export const exampleById = (id: string) => EXAMPLES.find((e) => e.id === id)
