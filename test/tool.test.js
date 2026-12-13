import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULT_CONFIG } from '../lib/config.js'
import { runtimeFactsReport } from '../lib/tool.js'

/** A prober stand-in holding one fixed snapshot. */
function proberWith(snapshot) {
  return {
    current: snapshot,
    async refresh() {},
  }
}

const FIVE_ONE = {
  at: 0,
  shells: [{
    tool: 'pwsh',
    family: 'powershell',
    parameters: ['command', 'timeout', 'run_in_background'],
    persistent: false,
    canBackground: true,
    probed: true,
    edition: 'Desktop',
    version: '5.1.19041.1',
  }],
}

test('the full report is the resident facts', () => {
  const text = runtimeFactsReport(proberWith(FIVE_ONE), DEFAULT_CONFIG)
  assert.match(text, /Windows PowerShell 5\.1\.19041\.1/)
})

test('an unknown probe says so instead of inventing a runtime', () => {
  const text = runtimeFactsReport(proberWith(undefined), DEFAULT_CONFIG)
  assert.match(text, /No runtime identity is known yet/)
})

test('a known feature answers with its requirement and its verdict', () => {
  const question = runtimeFactsReport(proberWith(FIVE_ONE), DEFAULT_CONFIG, '&&')
  assert.match(question, /needs 7\.0/)
  assert.match(question, /this session runs 5\.1\.19041\.1/)
  assert.match(question, /Not available here/)
  assert.match(question, /if \(\$LASTEXITCODE -eq 0\)/)
})

test('a feature the runtime supports answers as available', () => {
  const question = runtimeFactsReport(proberWith(FIVE_ONE), DEFAULT_CONFIG, 'pipeline chain')
  assert.match(question, /Not available here/)
})

test('an unmatched feature still returns the facts', () => {
  const question = runtimeFactsReport(proberWith(FIVE_ONE), DEFAULT_CONFIG, 'quantum flux')
  assert.match(question, /No handbook entry matches "quantum flux"/)
})
