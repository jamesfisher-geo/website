import { tagSides } from './tagSide'

const pin = (x: number, y = 100, visible = true) => ({ x, y, visible })

describe('tagSides', () => {
  it('puts tags on the right by default, and on the left near the right edge', () => {
    expect(tagSides([pin(500)], 1000)).toEqual(['right'])
    expect(tagSides([pin(950)], 1000)).toEqual(['left'])
  })

  it('turns the tags of neighbouring pins away from each other', () => {
    expect(tagSides([pin(400), pin(520)], 1000)).toEqual(['left', 'right'])
  })

  it('would rather run off a narrow screen than cover another pin', () => {
    expect(tagSides([pin(110), pin(180)], 360)).toEqual(['left', 'right'])
  })

  it('ignores pins that are hidden or well above or below', () => {
    expect(tagSides([pin(400), pin(520, 100, false)], 1000)[0]).toBe('right')
    expect(tagSides([pin(400), pin(520, 300)], 1000)[0]).toBe('right')
  })
})
