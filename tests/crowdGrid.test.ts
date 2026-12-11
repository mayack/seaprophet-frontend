import { describe, expect, it } from 'vitest'
import { CrowdGrid } from '@/components/maps/crowdGrid'

describe('CrowdGrid', () => {
  // 400 x 400 px: 10 x 10 cells of 40 px.
  const grid = () => {
    const g = new CrowdGrid()
    g.reset(400, 400)
    return g
  }

  it('finds every cell sparse before a count, and off-screen too', () => {
    const g = grid()
    expect(g.isSparse(10, 10)).toBe(true)
    expect(g.isSparse(-5, 10)).toBe(true)
  })

  it('flags a cell holding well over the average as overfull', () => {
    const g = grid()
    for (let i = 0; i < 100; i++)
      g.add((i % 10) * 40 + 5, Math.floor(i / 10) * 40 + 5)
    for (let i = 0; i < 3; i++) g.add(15, 15) // cell 0: 4, the rest 1
    expect(g.isOverfull(15, 15)).toBe(true)
    expect(g.isOverfull(215, 215)).toBe(false)
    // Average 1.03: a cell of 1 is below it, the crowded one isn't.
    expect(g.isSparse(215, 215)).toBe(true)
    expect(g.isSparse(15, 15)).toBe(false)
    g.remove(15, 15)
    expect(g.isOverfull(15, 15)).toBe(false) // 3 is the minimum cap
  })

  it('ignores off-screen particles and never counts below zero', () => {
    const g = grid()
    g.add(-1, 5)
    g.add(400, 5)
    g.remove(5, 5)
    g.add(5, 5)
    expect(g.isOverfull(5, 5)).toBe(false)
    expect(g.isSparse(45, 5)).toBe(true)
  })

  it('starts each count afresh', () => {
    const g = grid()
    for (let i = 0; i < 10; i++) g.add(5, 5)
    g.reset(400, 400)
    expect(g.isOverfull(5, 5)).toBe(false)
    expect(g.isSparse(5, 5)).toBe(true)
  })
})
