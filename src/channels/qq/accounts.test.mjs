import test from 'node:test'
import assert from 'node:assert/strict'
import { accountRouteOf } from './accounts.mjs'

const seats = [
  { id: 'seat-1', name: 'deepseek', preset: 'preset-original', provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
  { id: 'seat-qq', name: 'qq', preset: 'preset-qq', provider: 'deepseek-official', model: 'deepseek-v4-pro' },
]

test('qqPreset overrides the seat preset and keeps seat model route', () => {
  assert.deepEqual(accountRouteOf({ qqSeatId: 'seat-1', qqPreset: 'preset-selected' }, seats), {
    preset: 'preset-selected',
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
    reasoningEffort: 'high',
  })
})

test('empty qqPreset keeps the selected seat route', () => {
  assert.deepEqual(accountRouteOf({ qqSeatId: 'seat-1', qqPreset: '' }, seats), {
    preset: 'preset-original',
    provider: 'deepseek-official',
    model: 'deepseek-v4-pro',
    reasoningEffort: 'high',
  })
})

test('qqPreset alone is enough when no seat is selected', () => {
  assert.deepEqual(accountRouteOf({ qqSeatId: '', qqPreset: 'preset-original' }, seats), { preset: 'preset-original' })
})

test('missing seat still uses qqPreset', () => {
  assert.deepEqual(accountRouteOf({ qqSeatId: 'gone', qqPreset: 'preset-original' }, seats), { preset: 'preset-original' })
})

test('empty seat and preset leave routing to the global default', () => {
  assert.equal(accountRouteOf({ qqSeatId: '', qqPreset: '' }, seats), null)
})
