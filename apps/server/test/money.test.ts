import { allocate, parseCents, splitEqually, today } from '@vw/shared'
import { expect, it } from 'vitest'

it.each([
  ['12', 1200],
  ['12,5', 1250],
  ['12.50', 1250],
  ['1.234,50 €', 123450],
  ['1,234.50', 123450],
  ['1.234', 123400],
  ['0,01', 1],
  ['', null],
  ['-5', null],
  ['12,345,6', null],
  ['abc', null],
  ['9999999999', null],
])('reads "%s"', (text, cents) => expect(parseCents(text)).toBe(cents))

it('splits without losing cents', () => {
  expect(splitEqually(100, 3)).toEqual([34, 33, 33])
  expect(splitEqually(0, 2)).toEqual([0, 0])
  expect(allocate(100, [null, null])).toEqual([50, 50])
  expect(allocate(100, [60, 40])).toEqual([60, 40])
  expect(allocate(100, [60, null])).toBeNull()
  expect(allocate(null, [null])).toEqual([null])
  expect(allocate(null, [5])).toBeNull()
})

it('uses the German day for tax dates', () => {
  expect(today(new Date('2026-12-31T22:59:00Z'))).toBe('2026-12-31')
  expect(today(new Date('2026-12-31T23:01:00Z'))).toBe('2027-01-01')
})
