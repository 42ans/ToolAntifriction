import assert from 'node:assert/strict'
import test from 'node:test'

import { classifyFailure, compareVersions, entriesForFamily, hotEntriesForFamily } from '../data/handbook.js'

/**
 * Failure text captured from Windows PowerShell 5.1 by running each command and
 * reading stderr. These are the exact strings the diagnosis sees on the version
 * that lacks the feature.
 */
const CAPTURED_5_1 = {
  'ps-pipeline-chain': '+ $true && $true\n+        ~~\nThe token \'&&\' is not a valid statement separator in this version.\n    + CategoryInfo          : ParserError: (:) [], ParentContainsErrorRecordException\n    + FullyQualifiedErrorId : UnexpectedToken',
  'ps-ternary': 'At line:1 char:23\n+ $x = 1; $y = $x -gt 0 ? "yes" : "no"\n+                       ~\nUnexpected token \'?\' in expression or statement.\n    + FullyQualifiedErrorId : UnexpectedToken',
  'ps-null-coalesce': '+ $null ?? "fallback"\n+       ~~\nUnexpected token \'??\' in expression or statement.',
  'ps-null-assign': '+ $z = $null; $z ??= 5\n+                ~~~\nUnexpected token \'??=\' in expression or statement.',
  'ps-encoding-enumerator': 'Cannot bind parameter \'Encoding\'. Cannot convert value "utf8BOM" to type "Microsoft.PowerShell.Commands.FileSystemCmdletProviderEncoding". Error: "Unable to match the identifier name utf8BOM to a valid enumerator name.',
  'ps-foreach-parallel': 'ForEach-Object : Parameter set cannot be resolved using the specified named parameters.',
  'ps-convertfromjson-hashtable': 'ConvertFrom-Json : A parameter cannot be found that matches parameter name \'AsHashtable\'.',
  'ps-get-error': 'Get-Error : The term \'Get-Error\' is not recognized as the name of a cmdlet, function, script file, or operable program.',
  'ps-test-json': 'Test-Json : The term \'Test-Json\' is not recognized as the name of a cmdlet.',
  'ps-join-string': 'The term \'Join-String\' is not recognized as the name of a cmdlet.',
}

/**
 * Failure text captured from macOS `/bin/bash` 3.2.57 by running each command.
 * These are the exact strings the diagnosis sees on the version that lacks the
 * feature.
 */
const CAPTURED_BASH_3_2 = {
  'bash-declare-A': 'bash: declare: -A: invalid option\ndeclare: usage: declare [-afFirtx] [-p] [name[=value] ...]',
  'bash-case-conversion': 'bash: ${v,,}: bad substitution',
  'bash-mapfile': 'bash: mapfile: command not found',
  'bash-globstar': 'bash: shopt: globstar: invalid shell option name',
}

test('every captured bash 3.2 failure is attributed to its own entry', () => {
  for (const [id, text] of Object.entries(CAPTURED_BASH_3_2)) {
    const verdict = classifyFailure('bash', text, '3.2.57(1)-release')
    assert.ok(verdict !== undefined, `${id} produced no verdict`)
    assert.equal(verdict.entry.id, id)
    assert.equal(verdict.lacks, true, `${id} should be reported as missing on 3.2`)
  }
})

test('the same bash failure is not blamed on the version on a newer release', () => {
  const verdict = classifyFailure('bash', CAPTURED_BASH_3_2['bash-declare-A'], '5.2.21(1)-release')
  assert.ok(verdict !== undefined)
  assert.equal(verdict.lacks, false)
})

test('every captured 5.1 failure is attributed to its own entry', () => {
  for (const [id, text] of Object.entries(CAPTURED_5_1)) {
    const verdict = classifyFailure('powershell', text, '5.1.19041.1')
    assert.ok(verdict !== undefined, `${id} produced no verdict`)
    assert.equal(verdict.entry.id, id)
    assert.equal(verdict.lacks, true, `${id} should be reported as missing on 5.1`)
  }
})

test('the same failure is not blamed on the version when the runtime supports it', () => {
  const verdict = classifyFailure('powershell', CAPTURED_5_1['ps-pipeline-chain'], '7.4.1')
  assert.ok(verdict !== undefined)
  assert.equal(verdict.lacks, false)
})

test('an unrelated failure matches nothing', () => {
  assert.equal(classifyFailure('powershell', 'Error: cannot find path \'C:\\nope\'', '5.1'), undefined)
  assert.equal(classifyFailure('bash', CAPTURED_5_1['ps-ternary'], '5.2'), undefined)
})

test('entries without detection patterns only enrich the facts', () => {
  for (const family of ['powershell', 'bash', 'ripgrep']) {
    for (const entry of entriesForFamily(family)) {
      if (entry.detect.length > 0) continue
      assert.ok(
        entry.kind === 'behavior' || entry.kind === 'encoding',
        `${entry.id} has no patterns and cannot be diagnosed`,
      )
      assert.equal(classifyFailure(family, entry.fix, '5.1'), undefined)
    }
  }
})

test('the hot set covers both the gaps and the encoding defaults', () => {
  const gaps = hotEntriesForFamily('powershell', 'gap').map(entry => entry.id)
  const defaults = hotEntriesForFamily('powershell', 'default').map(entry => entry.id)
  assert.ok(gaps.includes('ps-pipeline-chain'))
  assert.ok(gaps.includes('ps-iswindows'))
  assert.ok(defaults.includes('ps-read-default-encoding'))
  assert.ok(defaults.includes('ps-write-default-encoding'))
})

test('version comparison treats trailing segments as zero', () => {
  assert.equal(compareVersions('5.1.19041', '7.0'), -1)
  assert.equal(compareVersions('7.4.1', '7.0'), 1)
  assert.equal(compareVersions('7.0', '7.0.0'), 0)
  assert.equal(compareVersions('5.2.21(1)-release', '4.0'), 1)
})

test('every entry carries the fields the renderer and the diagnosis read', () => {
  for (const family of ['powershell', 'bash', 'ripgrep']) {
    for (const entry of entriesForFamily(family)) {
      assert.equal(typeof entry.id, 'string')
      assert.equal(typeof entry.feature, 'string')
      assert.ok(entry.feature.length > 0)
      assert.equal(typeof entry.fix, 'string')
      assert.ok(entry.fix.length > 0)
      assert.ok(Array.isArray(entry.detect))
      assert.ok(entry.detect.every(pattern => pattern instanceof RegExp))
      assert.match(entry.requires, /^\d+\.\d+$|^any$/)
      assert.ok(['gap', 'default'].includes(entry.form))
    }
  }
})
