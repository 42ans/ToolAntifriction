import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULT_CONFIG, normalizeConfig } from '../lib/config.js'

test('an absent config yields every default', () => {
  assert.deepEqual(normalizeConfig(undefined), DEFAULT_CONFIG)
  assert.deepEqual(normalizeConfig({}), DEFAULT_CONFIG)
  assert.equal(DEFAULT_CONFIG.homeDirectoryGuard, true)
})

test('a provided key overrides only itself', () => {
  const config = normalizeConfig({ probeRefreshMs: 0 })
  assert.equal(config.probeRefreshMs, 0)
  assert.equal(config.backgroundLongTasks, DEFAULT_CONFIG.backgroundLongTasks)
})

test('an unknown key fails loudly', () => {
  assert.throws(() => normalizeConfig({ probeRuntime: true }), /unknown config key "probeRuntime"/)
})

test('a wrong boolean type fails loudly', () => {
  assert.throws(() => normalizeConfig({ encodingFacts: 'yes' }), /encodingFacts must be a boolean/)
})

test('a numeric key below its floor fails loudly', () => {
  assert.throws(() => normalizeConfig({ probeTimeoutMs: 10 }), /probeTimeoutMs must be an integer >= 1000/)
  assert.throws(() => normalizeConfig({ backgroundThresholdMs: 0 }), /backgroundThresholdMs/)
})

test('a non-object config fails loudly', () => {
  assert.throws(() => normalizeConfig([]), /config must be an object/)
  assert.throws(() => normalizeConfig('on'), /config must be an object/)
})
