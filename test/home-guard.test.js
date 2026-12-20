import assert from 'node:assert/strict'
import test from 'node:test'

import { attachHomeGuard, homeGuardMessage, inspectPowerShellCommand } from '../lib/home-guard.js'

/** A fixed literal home used to test the literal-path comparison. */
const HOME_DIR = 'C:\\Users\\Example'

/** The rule a command matches under the fixed home. */
function rule(command, options = { home: HOME_DIR }) {
  return inspectPowerShellCommand(command, options)?.rule
}

test('the incident command is rejected at the assignment before anything runs', () => {
  const incident = "$home = 'C:\\Temp\\antifriction-check'; Remove-Item -Recurse -Force $home"
  assert.equal(rule(incident), 'assign-home')
})

test('every casing and spelling of an assignment to HOME is rejected', () => {
  for (const command of [
    "$HOME = 'x'",
    "$Home = 'x'",
    "${home} = 'C:\\Temp\\x'",
    "$global:HOME = 'x'",
    "$script:home = 'x'",
    "$local:HOME += 'x'",
    '$HOME+="x"',
    '$HOME = "x"',
    '$HOME++',
    '$home--',
    "$HOME = 'x'\nRemove-Item -Recurse -Force $HOME",
  ]) {
    assert.equal(rule(command), 'assign-home', command)
  }
})

test('a failed assignment inside a larger script is rejected wherever it appears', () => {
  const script = [
    "$tempDir = 'C:\\Temp\\antifriction-check'",
    'New-Item -ItemType Directory -Path $tempDir -Force | Out-Null',
    '$home = $tempDir',
    'Remove-Item -LiteralPath $home -Recurse -Force',
  ].join('\n')
  assert.equal(rule(script), 'assign-home')
})

test('HOME text inside strings, comments, and here-strings is not an assignment', () => {
  const here = [
    "@'",
    '$HOME = placeholder',
    "'@",
    'Write-Output $env:TEMP',
  ].join('\n')
  for (const command of [
    'Write-Output "$HOME = placeholder"',
    "Write-Output '$HOME = placeholder'",
    'Write-Output "$HOME = placeholder"; Remove-Item -Recurse -Force $env:TEMP\\check',
    '# $HOME = placeholder',
    "<# $HOME = placeholder #>\nRemove-Item -Recurse -Force $env:TEMP\\check",
    here,
    "$homepage = 'x'; Remove-Item -Recurse -Force $homepage",
    "$home2 = 'x'; Write-Output $home2",
    'Write-Output $HOME',
  ]) {
    assert.equal(rule(command), undefined, command)
  }
})

test('a recursive removal that targets the profile through HOME is rejected', () => {
  for (const command of [
    'Remove-Item -Recurse -Force $home',
    'remove-item $HOME -Recurse -Force',
    'Remove-Item -Force $home -Recurse',
    'Remove-Item -LiteralPath "$HOME" -Recurse -Force',
    'Remove-Item -Path ${HOME} -Recurse -Force',
    'Remove-Item -Recurse -Force ${home}\\',
    'Remove-Item -Recurse -Force $global:HOME',
    'Remove-Item -Recurse -Force -Path:$HOME',
    'Remove-Item -Recurse -Force -LiteralPath:"$HOME"',
    'Remove-Item -Recurse -Force ($HOME)',
    'Remove-Item -Recurse -Force @($HOME)',
    'Remove-Item -Recurse -Force $($HOME)',
    "Remove-Item -Recurse -Force $HOME -ErrorAction Stop",
    'ri $HOME -Recurse -Force',
    'rd -Recurse -Force $HOME',
    'del $home -Recurse -Force',
    'erase $HOME -Recurse -Force',
    'rm -Recurse -Force $HOME',
    'rm -r $HOME',
    'rm -rf $HOME',
    'rm -fr $home',
    'Remove-Item -Recurse:$true -Force $HOME',
  ]) {
    assert.equal(rule(command), 'delete-home-root', command)
  }
})

test('the profile contents are protected with or without an explicit Recurse switch', () => {
  for (const command of [
    'Remove-Item -Recurse -Force $HOME\\*',
    'Remove-Item -Recurse -Force "$HOME\\*"',
    'Remove-Item -Force $home\\*',
    'Remove-Item -Path "$HOME/*" -Force',
    'Remove-Item -Recurse -Force $HOME\\*\\',
    'Remove-Item -Force -Path:$HOME\\*',
  ]) {
    assert.equal(rule(command), 'delete-home-contents', command)
  }
})

test('the profile is also protected through tilde, the environment, and a literal path', () => {
  for (const command of [
    'Remove-Item -Recurse -Force ~',
    'Remove-Item -Recurse -Force ~/',
    'Remove-Item -Recurse -Force $env:USERPROFILE',
    'Remove-Item -Recurse -Force ${env:USERPROFILE}',
    'Remove-Item -Recurse -Force $Env:UserProfile\\',
    "Remove-Item -Recurse -Force 'C:\\Users\\Example'",
    'Remove-Item -Recurse -Force "c:/users/example/"',
    'Remove-Item -Recurse -Force C:\\Users\\Example\\',
  ]) {
    assert.equal(rule(command), 'delete-home-root', command)
  }
  for (const command of [
    'Remove-Item -Force ~\\*',
    'Remove-Item -Force $env:USERPROFILE\\*',
    'Remove-Item -Force "C:\\Users\\Example\\*"',
  ]) {
    assert.equal(rule(command), 'delete-home-contents', command)
  }
})

test('legitimate cleanup and read-only uses of HOME are left alone', () => {
  for (const command of [
    "Remove-Item -Recurse -Force $env:TEMP\\antifriction-check",
    'Remove-Item -Recurse -Force -Path:$env:TEMP\\antifriction-check',
    "$tempDir = 'C:\\Temp\\antifriction-check'; Remove-Item -LiteralPath $tempDir -Recurse -Force",
    "$tempDir = Join-Path $env:TEMP 'antifriction-check'; Remove-Item -LiteralPath $tempDir -Recurse -Force",
    'Remove-Item -Recurse -Force "$HOME\\AppData\\Local\\Temp\\antifriction-check"',
    'Remove-Item -Recurse -Force $HOME\\Documents\\scratch',
    'Remove-Item -Recurse -Force C:\\Users\\Example\\scratch',
    'Remove-Item -Recurse -Force $env:USERPROFILE\\scratch',
    'Remove-Item -Recurse -Force ~/scratch',
    'Remove-Item -Recurse:$false -Force $HOME',
    'Remove-Item -Recurse -Force $HOME -WhatIf',
    'Remove-Item $HOME -Force',
    'Get-Content $HOME\\.gitconfig',
    'Get-ChildItem $HOME | Select-Object -First 1',
    'Write-Output "cleanup under $HOME"',
  ]) {
    assert.equal(rule(command), undefined, command)
  }
})

test('the literal path comparison is off when no home directory is supplied', () => {
  assert.equal(inspectPowerShellCommand("Remove-Item -Recurse -Force 'C:\\Users\\Example'"), undefined)
})

test('a removal whose literal home directory is spelled with a different case is still rejected', () => {
  assert.equal(rule("Remove-Item -Recurse -Force 'c:\\users\\EXAMPLE'"), 'delete-home-root')
})

test('enumeration of the profile into a removal is rejected', () => {
  for (const command of [
    'Get-ChildItem $HOME -Force | Remove-Item -Recurse -Force',
    'gci -Path $HOME | Remove-Item -Force',
    'Get-ChildItem -LiteralPath $HOME | Remove-Item -Force',
    'dir $HOME | Remove-Item -Recurse -Force',
    'Get-ChildItem $HOME -Recurse | Remove-Item -Force',
    "Get-ChildItem -LiteralPath $HOME | Where-Object { $_.Name -like 'tmp*' } | Remove-Item -Recurse -Force",
    'Get-ChildItem $HOME | ForEach-Object { Remove-Item $_.FullName -Recurse -Force }',
    'Get-ChildItem $HOME | Remove-Item $_.PSPath -Force',
    'Get-ChildItem $HOME | Remove-Item -Recurse -WhatIf',
  ]) {
    const expected = command.includes('-WhatIf') ? undefined : 'delete-home-pipeline'
    assert.equal(rule(command), expected, command)
  }
})

test('enumeration of another directory into a removal is left alone', () => {
  for (const command of [
    'Get-ChildItem $env:TEMP\\antifriction-check | Remove-Item -Recurse -Force',
    'Get-ChildItem $HOME\\Documents | Remove-Item -Recurse -Force',
    'Get-ChildItem .\\build | Remove-Item -Recurse -Force',
    'Get-ChildItem $HOME | Select-Object -First 1',
  ]) {
    assert.equal(rule(command), undefined, command)
  }
})

test('commands outside the inspected shapes are left to the runtime', () => {
  for (const command of [
    '',
    '   ',
    'Get-Date',
    "cmd /c rd /s /q '%USERPROFILE%'",
    '$target = $HOME; Remove-Item -Recurse -Force $target',
    "Set-Variable -Name HOME -Value 'C:\\Temp\\x'",
    'Remove-Item -Recurse -Force $env:TEMP',
  ]) {
    assert.equal(rule(command), undefined, JSON.stringify(command))
  }
})

test('a command that is not a string is left alone', () => {
  assert.equal(inspectPowerShellCommand(undefined), undefined)
  assert.equal(inspectPowerShellCommand(null), undefined)
  assert.equal(inspectPowerShellCommand(['Remove-Item $HOME -Recurse']), undefined)
})

test('every denial explains the hazard without second-person or parenthetical asides', () => {
  for (const name of ['assign-home', 'delete-home-root', 'delete-home-contents', 'delete-home-pipeline']) {
    const message = homeGuardMessage(name)
    assert.match(message, /^Blocked before execution by DSH Tool Antifriction: /)
    assert.match(message, /\$HOME/)
    assert.match(message, /not executed|No statement in this call was executed/)
    assert.doesNotMatch(message, /\byou\b|\byour\b/i)
    assert.doesNotMatch(message, /[()]/)
    assert.doesNotMatch(message, /\//)
    assert.ok(message.length < 900)
  }
  assert.match(homeGuardMessage('assign-home'), /read-only automatic variable/)
  assert.match(homeGuardMessage('assign-home'), /non-terminating error/)
  assert.match(homeGuardMessage('assign-home'), /\$tempDir/)
  assert.match(homeGuardMessage('delete-home-root'), /recursively deletes the user profile directory/)
})

/** Capture the pre-execute listener with a config a test can change in place. */
function install(initial) {
  const listeners = []
  const state = { homeDirectoryGuard: true, ...initial }
  attachHomeGuard({
    on(name, listener) {
      listeners.push({ name, listener })
      return () => {}
    },
  }, () => state, { home: HOME_DIR })
  return { listeners, state }
}

/** A pwsh execution record with an unaborted signal. */
function pwsh(command, overrides = {}) {
  return {
    name: 'pwsh',
    arguments: { command },
    signal: new AbortController().signal,
    ...overrides,
  }
}

test('the gate denies the incident and leaves the next policy listener untouched', async () => {
  const { listeners } = install()
  assert.deepEqual(listeners.map(entry => entry.name), ['tools/pre-execute'])
  let downstreamCalled = false
  const decision = await listeners[0].listener(
    pwsh("$home = 'C:\\Temp\\antifriction-check'; Remove-Item -Recurse -Force $home"),
    async () => {
      downstreamCalled = true
      return { kind: 'allow' }
    },
  )
  assert.equal(downstreamCalled, false)
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.info.code, 'ANTIFRICTION_UNSAFE_HOME')
  assert.match(decision.reason, /assigns to `\$HOME`/)
})

test('the gate passes safe commands and non-pwsh tools through to the next listener', async () => {
  const { listeners } = install()
  const next = async () => ({ kind: 'allow' })
  assert.deepEqual(
    await listeners[0].listener(pwsh("$tempDir = 'C:\\Temp\\check'; Remove-Item -LiteralPath $tempDir -Recurse -Force"), next),
    { kind: 'allow' },
  )
  assert.deepEqual(await listeners[0].listener(pwsh('Remove-Item -Recurse -Force $env:TEMP\\check'), next), { kind: 'allow' })
  assert.deepEqual(await listeners[0].listener(pwsh('Remove-Item -Recurse -Force $HOME', { name: 'bash' }), next), { kind: 'allow' })
  assert.deepEqual(await listeners[0].listener({ name: 'pwsh', arguments: {}, signal: new AbortController().signal }, next), { kind: 'allow' })
  assert.deepEqual(await listeners[0].listener({ name: 'pwsh', arguments: { command: 42 }, signal: new AbortController().signal }, next), { kind: 'allow' })
})

test('the switch and the caller signal are read on every call', async () => {
  const { listeners, state } = install()
  const next = async () => ({ kind: 'allow' })
  const incident = "$home = 'x'; Remove-Item -Recurse -Force $home"
  assert.equal((await listeners[0].listener(pwsh(incident), next)).kind, 'deny')

  state.homeDirectoryGuard = false
  assert.deepEqual(await listeners[0].listener(pwsh(incident), next), { kind: 'allow' })

  state.homeDirectoryGuard = true
  const controller = new AbortController()
  controller.abort()
  assert.deepEqual(await listeners[0].listener(pwsh(incident, { signal: controller.signal }), next), { kind: 'allow' })
})
