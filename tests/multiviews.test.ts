import { describe, expect, it } from 'vitest'
import type { Multiview } from '@/api/sargo/interfaces/user'
import { CONFIG } from '@/constants/config'
import { applyMultiviewMutation, normalizeMultiviews } from '@/lib/multiviews'

const { maxMultiviews, maxCams, nameMaxLength } = CONFIG.multiviews

const range = (length: number): number[] =>
  Array.from({ length }, (_, i) => i + 1)

const full = (count: number): Multiview[] =>
  range(count).map((n) => ({ id: `m${n}`, name: `View ${n}`, spotIds: [] }))

const two: Multiview[] = [
  { id: 'a', name: 'North', spotIds: [1, 2] },
  { id: 'b', name: 'South', spotIds: [3] },
]

describe('normalizeMultiviews', () => {
  it('returns an empty list for anything that is not one', () => {
    expect(normalizeMultiviews(undefined)).toEqual([])
    expect(normalizeMultiviews({ id: 'a' })).toEqual([])
  })

  it('drops entries without an id or a name', () => {
    const stored = [
      null,
      { name: 'No id', spotIds: [] },
      { id: '', name: 'Empty id', spotIds: [] },
      { id: 'a', name: '   ', spotIds: [] },
      { id: 'b', name: ' Kept ', spotIds: [1] },
    ]
    expect(normalizeMultiviews(stored)).toEqual([
      { id: 'b', name: 'Kept', spotIds: [1] },
    ])
  })

  it('keeps valid spot ids once each, in order', () => {
    const stored = [{ id: 'a', name: 'A', spotIds: [3, 1, 3, 0, -2, 1.5, '4'] }]
    expect(normalizeMultiviews(stored)[0].spotIds).toEqual([3, 1])
  })

  it('holds everything to the limits', () => {
    const stored = full(maxMultiviews + 2).map((multiview) => ({
      ...multiview,
      name: 'x'.repeat(nameMaxLength + 5),
      spotIds: range(maxCams + 3),
    }))
    const result = normalizeMultiviews(stored)
    expect(result).toHaveLength(maxMultiviews)
    expect(result[0].name).toHaveLength(nameMaxLength)
    expect(result[0].spotIds).toEqual(range(maxCams))
  })
})

describe('applyMultiviewMutation', () => {
  it('creates an empty multiview at the end', () => {
    expect(
      applyMultiviewMutation(two, { type: 'create', id: 'c', name: ' West ' })
    ).toEqual([...two, { id: 'c', name: 'West', spotIds: [] }])
  })

  it('ignores a repeated create, so a retry is safe', () => {
    expect(
      applyMultiviewMutation(two, { type: 'create', id: 'a', name: 'Again' })
    ).toEqual(two)
  })

  it('refuses a create without a name, with a bad id, or past the limit', () => {
    const create = (list: Multiview[], id: string, name: string) => () =>
      applyMultiviewMutation(list, { type: 'create', id, name })
    expect(create(two, 'c', '  ')).toThrow('Give the multiview a name')
    expect(create(two, 'Not Valid', 'West')).toThrow('Invalid multiview')
    expect(create(two, 'x'.repeat(17), 'West')).toThrow('Invalid multiview')
    expect(create(full(maxMultiviews), 'c', 'West')).toThrow(
      `You can have up to ${maxMultiviews} multiviews`
    )
  })

  it('renames only the target', () => {
    expect(
      applyMultiviewMutation(two, { type: 'rename', id: 'b', name: 'Algarve' })
    ).toEqual([two[0], { ...two[1], name: 'Algarve' }])
  })

  it('adds a spot once', () => {
    const add = { type: 'add-spot', id: 'b', spotId: 9 } as const
    const added = applyMultiviewMutation(two, add)
    expect(added[1].spotIds).toEqual([3, 9])
    expect(applyMultiviewMutation(added, add)).toEqual(added)
  })

  it('refuses a spot past the limit or with a bad id', () => {
    const crowded = [{ id: 'a', name: 'A', spotIds: range(maxCams) }]
    expect(() =>
      applyMultiviewMutation(crowded, {
        type: 'add-spot',
        id: 'a',
        spotId: maxCams + 1,
      })
    ).toThrow(`A multiview holds up to ${maxCams} webcams`)
    expect(() =>
      applyMultiviewMutation(two, { type: 'add-spot', id: 'a', spotId: -1 })
    ).toThrow('Invalid spot')
  })

  it('removes a spot', () => {
    expect(
      applyMultiviewMutation(two, { type: 'remove-spot', id: 'a', spotId: 1 })
    ).toEqual([{ ...two[0], spotIds: [2] }, two[1]])
  })

  it('deletes the target, and does nothing if it is already gone', () => {
    expect(applyMultiviewMutation(two, { type: 'delete', id: 'a' })).toEqual([
      two[1],
    ])
    expect(applyMultiviewMutation(two, { type: 'delete', id: 'zz' })).toEqual(
      two
    )
  })

  it('says so when the multiview to change is gone', () => {
    expect(() =>
      applyMultiviewMutation(two, { type: 'rename', id: 'zz', name: 'X' })
    ).toThrow('This multiview no longer exists')
  })
})
