import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerLinkFromSettings, buildPersonSummary } from './person-profile.mjs'
import { normalizeConfig, resolvePeers } from './cross-session-memory.mjs'
import { isMasterMemoryEnabled, isPresetMemoryEnabled } from './cross-session-memory-write.mjs'
import { configureCwdPolicy, noteCwdOptOut, resetCwdOptOutSessions } from '../host-context/cwd.mjs'

test('fresh settings never identify a personal owner or enable cross-session memory', () => {
  const link = ownerLinkFromSettings({})
  assert.deepEqual(link.telegramOwnerIds, [])
  assert.deepEqual(link.qqOwnerOpenIds, [])
  assert.deepEqual(link.presets, [])
  assert.equal(link.shareGroups, false)
  assert.equal(normalizeConfig({ skipLearned: true }).enabled, false)
  assert.equal(isMasterMemoryEnabled({}), false)
  assert.equal(isPresetMemoryEnabled({ crossSessionMemoryEnabled: true }, 'arbitrary'), false)
  assert.equal(resolvePeers({ config: {} }).ok, false)
  assert.match(buildPersonSummary({ channel: 'telegram', peerId: '9000000001', link }), /role=peer/)
})

test('explicit settings enable only the configured identities, presets and sharing', () => {
  const cfg = { crossSessionMemoryEnabled: true, crossSessionOwnerTelegramIds: '9000000001',
    crossSessionOwnerQqOpenIds: 'TEST_OWNER_OPEN_ID', crossSessionShareGroups: true,
    chatroomSeats: [{ preset: 'chosen-persona', crossSessionMemoryEnabled: true }] }
  const link = ownerLinkFromSettings(cfg)
  assert.deepEqual(link.telegramOwnerIds, ['9000000001'])
  assert.deepEqual(link.qqOwnerOpenIds, ['TEST_OWNER_OPEN_ID'])
  assert.deepEqual(link.presets, ['chosen-persona'])
  assert.equal(isPresetMemoryEnabled(cfg, 'chosen-persona'), true)
  assert.equal(isPresetMemoryEnabled(cfg, 'another-persona'), false)
  assert.equal(normalizeConfig({ ...cfg, skipLearned: true }).enabled, true)
  assert.equal(normalizeConfig({ ...cfg, crossSessionMemoryEnabled: false, enabled: true, skipLearned: true }).enabled, false)
})

test('preset-specific context changes require explicit configuration', () => {
  configureCwdPolicy({})
  resetCwdOptOutSessions()
  const context = { agent: { session: { id: 'privacy-defaults', header: { agentPreset: 'chosen-persona' } } } }
  const assembly = { contexts: [{ name: 'working-directory:current' }] }
  assert.equal(noteCwdOptOut(assembly, context), false)
  configureCwdPolicy({ cwdOptOutPresets: 'chosen-persona' })
  assert.equal(noteCwdOptOut(assembly, context), true)
  assert.deepEqual(assembly.contexts, [])
  configureCwdPolicy({})
})
