import { expect, test } from 'vitest'
import { fitCrop, FULL_CROP, photoDimensions, editRatioCrop } from './photo'

test('가로 또는 세로 방향키로 4:5 영역을 키우고 왼쪽 위를 고정한다', () => {
  const crop = { x: .1, y: .1, width: .4, height: .5 }
  for (const end of [{ x: .1, y: 0 }, { x: 0, y: .1 }]) {
    const next = editRatioCrop(crop, { x: 0, y: 0 }, end, 'se', 1, .8)
    expect(next.width).toBeGreaterThan(crop.width)
    expect(next.height).toBeGreaterThan(crop.height)
    expect(next.x).toBe(.1); expect(next.y).toBe(.1)
    expect(next.width / next.height).toBeCloseTo(.8)
  }
})
test('왼쪽 위 모서리를 늘려도 오른쪽 아래는 고정되고 경계를 넘지 않는다', () => {
  const crop = { x: .2, y: .25, width: .4, height: .5 }
  const next = editRatioCrop(crop, { x: 0, y: 0 }, { x: -1, y: -1 }, 'nw', 1, .8)
  expect(next.x).toBeGreaterThanOrEqual(0); expect(next.y).toBeGreaterThanOrEqual(0)
  expect(next.x + next.width).toBeCloseTo(.6); expect(next.y + next.height).toBeCloseTo(.75)
  expect(next.width / next.height).toBeCloseTo(.8)
})
test('이미지 오른쪽 가장자리에서 세로로 그려도 폭이 0인 영역을 만들지 않는다', () => {
  const next = editRatioCrop(FULL_CROP, { x: 1, y: 1 }, { x: 1, y: .5 }, 'draw', 1, .8)
  expect(next.width).toBeGreaterThan(0); expect(next.height).toBeGreaterThan(0)
  expect(next.x + next.width).toBeCloseTo(1); expect(next.y + next.height).toBeCloseTo(1)
})
test.each([[1600, 900], [900, 1600], [1000, 1000]])('피드 자르기는 원본 %s×%s에서 4:5 영역을 유지한다', (width, height) => {
  const crop = fitCrop(FULL_CROP, width / height, 4 / 5)
  const size = photoDimensions(width, height, 0, crop)
  expect(size.width / size.height).toBeCloseTo(4 / 5, 2)
  expect(crop.x).toBeGreaterThanOrEqual(0); expect(crop.y).toBeGreaterThanOrEqual(0)
  expect(crop.x + crop.width).toBeLessThanOrEqual(1); expect(crop.y + crop.height).toBeLessThanOrEqual(1)
})
