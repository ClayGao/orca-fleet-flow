import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MIN_WHOLE, savedCamera, showsCard, wholeZoom } from '../src/ui/camera.js'

const wide = { w: 1300, h: 900 }
const cam = { x: -120, y: 40, z: 0.8 }

test('a camera saved at 394 px opens as See all at 1300 px', () => {
  assert.equal(savedCamera({ ...cam, w: 394, h: 900 }, wide), null)
  assert.equal(savedCamera({ ...cam, w: 1300, h: 400 }, wide), null)
})

test('a camera saved at the same or nearly the same size stays where it was', () => {
  assert.deepEqual(savedCamera({ ...cam, ...wide }, wide), cam)
  assert.deepEqual(savedCamera({ ...cam, w: 1100, h: 800 }, wide), cam)
})

test('a camera saved without a size, or broken, opens as See all', () => {
  for (const saved of [cam, null, 'x', { ...cam, ...wide, z: 0 }, { ...cam, ...wide, x: null }]) assert.equal(savedCamera(saved, wide), null)
})

test('a view with no card in it is noticed, one open conversation is enough', () => {
  const card = { x: 0, y: 0, w: 280, h: 60 }
  assert.equal(showsCard({ x: 0, y: 0, z: 1 }, wide, [card]), true)
  assert.equal(showsCard({ x: 5000, y: 0, z: 1 }, wide, [card]), false)
  assert.equal(showsCard({ x: -275, y: 0, z: 1 }, wide, [card]), false)
  assert.equal(showsCard({ x: -400, y: -900, z: 2 }, wide, [{ x: 0, y: 0, w: 600, h: 900 }]), true)
})

test('See all shrinks only as much as needed, never under 30% and never over 100%', () => {
  assert.equal(wholeZoom({ w: 1300, h: 900 }, wide), 1)
  assert.equal(wholeZoom({ w: 400, h: 200 }, wide), 1)
  assert.equal(wholeZoom({ w: 1300, h: 1200 }, wide), 0.75)
  assert.equal(wholeZoom({ w: 2000, h: 900 }, wide), 0.65)
  assert.equal(wholeZoom({ w: 1300, h: 9000 }, wide), MIN_WHOLE)
  assert.equal(MIN_WHOLE, 0.3)
})
