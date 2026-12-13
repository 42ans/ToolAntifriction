/**
 * Version handbook: the differences between mainline releases of the runtimes
 * DSH tools sit in front of.
 *
 * One entry answers three questions at once: which runtime and minimum version
 * a feature needs, what the failure looks like when the running version is
 * older, and the smallest rewrite that works there. The runtime facts use the
 * same entries, so a session learns the gaps before it writes a command rather
 * than after.
 *
 * `detect` patterns run against a failed call's model-visible text. A pattern
 * anchored on a stable identifier is preferred over prose that a localized
 * installation translates.
 */

/**
 * @typedef {object} HandbookEntry
 * @property {string} id - stable identifier.
 * @property {'powershell'|'bash'|'ripgrep'} family - the runtime the entry describes.
 * @property {string} requires - minimum version that supports the feature.
 * @property {'syntax'|'parameter'|'missing-command'|'behavior'|'encoding'} kind - the class of failure.
 * @property {'gap'|'default'} form - `gap` names an unavailable feature; `default` names a behavior of the version that is running.
 * @property {string} feature - one line naming the feature or behavior.
 * @property {RegExp[]} detect - patterns that identify the failure text.
 * @property {string} fix - the smallest rewrite that works on the older version.
 * @property {boolean} [hot] - whether the resident facts mention it proactively.
 */

/** Entries ordered from most to least likely to bite a model-written command. */
export const HANDBOOK = [
  {
    id: 'ps-pipeline-chain',
    family: 'powershell',
    requires: '7.0',
    kind: 'syntax',
    form: 'gap',
    hot: true,
    feature: '`&&` and `||` pipeline chain operators',
    detect: [
      /The token '&&' is not a valid statement separator/i,
      /The token '\|\|' is not a valid statement separator/i,
    ],
    fix: 'Chain with `;` and test the exit code: `git add -A; if ($LASTEXITCODE -eq 0) { git commit -m x }`.',
  },
  {
    id: 'ps-ternary',
    family: 'powershell',
    requires: '7.0',
    kind: 'syntax',
    form: 'gap',
    hot: true,
    feature: 'the `? :` ternary operator',
    detect: [/Unexpected token '\?' in expression or statement/i],
    fix: 'Use `if ($cond) { $a } else { $b }`.',
  },
  {
    id: 'ps-null-coalesce',
    family: 'powershell',
    requires: '7.0',
    kind: 'syntax',
    form: 'gap',
    hot: true,
    feature: 'the `??` null-coalescing operator',
    detect: [/Unexpected token '\?\?' in expression or statement/i],
    fix: 'Use `if ($null -eq $x) { $x = $fallback }`.',
  },
  {
    id: 'ps-null-assign',
    family: 'powershell',
    requires: '7.0',
    kind: 'syntax',
    form: 'gap',
    hot: true,
    feature: 'the `??=` null-coalescing assignment operator',
    detect: [/Unexpected token '\?\?=' in expression or statement/i],
    fix: 'Use `if ($null -eq $x) { $x = $value }`.',
  },
  {
    id: 'ps-encoding-enumerator',
    family: 'powershell',
    requires: '6.0',
    kind: 'encoding',
    form: 'gap',
    hot: true,
    feature: 'the `utf8BOM`, `utf8NoBOM`, and `ansi` `-Encoding` values',
    detect: [
      /Unable to match the identifier name utf8BOM/i,
      /Unable to match the identifier name utf8NoBOM/i,
      /Unable to match the identifier name ansi/i,
    ],
    fix: 'Use `-Encoding UTF8` for BOM or `-Encoding Default` for the ANSI code page; write bytes with `[System.IO.File]::WriteAllText` when the BOM must be exact.',
  },
  {
    id: 'ps-foreach-parallel',
    family: 'powershell',
    requires: '7.0',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: '`ForEach-Object -Parallel`',
    detect: [/Parameter set cannot be resolved using the specified named parameters/i],
    fix: 'Use `foreach ($item in $items) { }` sequentially, or `Start-Job` for real parallelism.',
  },
  {
    id: 'ps-convertfromjson-hashtable',
    family: 'powershell',
    requires: '6.0',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: '`ConvertFrom-Json -AsHashtable`',
    detect: [/matches parameter name 'AsHashtable'/i],
    fix: 'Convert the returned object into a hashtable by hand, or read the JSON with `[System.Text.Json]` through `Add-Type`.',
  },
  {
    id: 'ps-get-error',
    family: 'powershell',
    requires: '7.0',
    kind: 'missing-command',
    form: 'gap',
    hot: false,
    feature: 'the `Get-Error` cmdlet',
    detect: [/The term 'Get-Error' is not recognized/i],
    fix: 'Inspect `$Error[0]` and `$Error[0].Exception` instead.',
  },
  {
    id: 'ps-test-json',
    family: 'powershell',
    requires: '6.1',
    kind: 'missing-command',
    form: 'gap',
    hot: false,
    feature: 'the `Test-Json` cmdlet',
    detect: [/The term 'Test-Json' is not recognized/i],
    fix: 'Validate with `try { $null = $text | ConvertFrom-Json; $true } catch { $false }`.',
  },
  {
    id: 'ps-join-string',
    family: 'powershell',
    requires: '7.0',
    kind: 'missing-command',
    form: 'gap',
    hot: false,
    feature: 'the `Join-String` cmdlet',
    detect: [/The term 'Join-String' is not recognized/i],
    fix: 'Use `$values -join ","`.',
  },
  {
    id: 'ps-clean-block',
    family: 'powershell',
    requires: '7.3',
    kind: 'missing-command',
    form: 'gap',
    hot: false,
    feature: 'the `clean { }` block',
    detect: [/The term 'clean' is not recognized/i],
    fix: 'Put the cleanup statements after the body in a `finally { }` block.',
  },
  {
    id: 'ps-iswindows',
    family: 'powershell',
    requires: '6.0',
    kind: 'behavior',
    form: 'gap',
    hot: true,
    feature: 'the `$IsWindows`, `$IsLinux`, and `$IsMacOS` automatic variables',
    detect: [],
    fix: 'Test `$env:OS -eq \'Windows_NT\'` instead; the `$Is*` variables are `$null` on 5.1, so an `if ($IsWindows)` branch silently never runs.',
  },
  {
    id: 'ps-read-default-encoding',
    family: 'powershell',
    requires: '6.0',
    kind: 'encoding',
    form: 'default',
    hot: true,
    feature: 'the default encoding `Get-Content` decodes a file with',
    detect: [],
    fix: 'Pass `-Encoding UTF8` when the file is UTF-8; without it 5.1 decodes the ANSI code page, so non-ASCII text arrives garbled instead of failing.',
  },
  {
    id: 'ps-write-default-encoding',
    family: 'powershell',
    requires: '6.0',
    kind: 'encoding',
    form: 'default',
    hot: true,
    feature: 'the encoding `>` and `Out-File` write with',
    detect: [],
    fix: 'Pass `-Encoding UTF8`; without it 5.1 writes UTF-16LE from `>` and `Out-File`, which every other tool reads as binary junk.',
  },
  {
    id: 'ps-psstyle',
    family: 'powershell',
    requires: '7.0',
    kind: 'behavior',
    form: 'gap',
    hot: false,
    feature: 'the `$PSStyle` formatting switch',
    detect: [],
    fix: 'Set `$env:NO_COLOR = \'1\'` instead; the harness already sets it.',
  },
  {
    id: 'ps-native-argument-passing',
    family: 'powershell',
    requires: '7.3',
    kind: 'behavior',
    form: 'gap',
    hot: false,
    feature: '`$PSNativeCommandArgumentPassing` control over native argument quoting',
    detect: [],
    fix: 'Quote arguments for the native program by hand and avoid embedding double quotes in a single argument.',
  },
  {
    id: 'bash-declare-A',
    family: 'bash',
    requires: '4.0',
    kind: 'syntax',
    form: 'gap',
    hot: true,
    feature: 'associative arrays (`declare -A`)',
    detect: [
      /declare: -A: invalid option/i,
      /declare: usage: declare \[-afFirtx\]/i,
    ],
    fix: 'Pair two indexed arrays, keys and values, and scan them; `declare -A` parses as a builtin call, so the script keeps running after the option error.',
  },
  {
    id: 'bash-case-conversion',
    family: 'bash',
    requires: '4.0',
    kind: 'parameter',
    form: 'gap',
    hot: true,
    feature: '`${var,,}` and `${var^^}` case conversion',
    detect: [/bad substitution/i],
    fix: '`printf \'%s\' "$v" | tr \'[:upper:]\' \'[:lower:]\'`. The expansion is rejected when evaluated, so a bashism in a rarely taken branch survives every test run.',
  },
  {
    id: 'bash-mapfile',
    family: 'bash',
    requires: '4.0',
    kind: 'missing-command',
    form: 'gap',
    hot: true,
    feature: 'the `mapfile` and `readarray` builtins',
    detect: [/mapfile: command not found/i, /readarray: command not found/i],
    fix: '`while IFS= read -r line; do arr+=("$line"); done < file`. Arrays and `+=` exist in 3.2.',
  },
  {
    id: 'bash-append-both',
    family: 'bash',
    requires: '4.0',
    kind: 'syntax',
    form: 'gap',
    hot: true,
    feature: 'the `&>>` redirect that appends both streams',
    detect: [/syntax error near unexpected token `>'/i],
    fix: '`cmd >>log 2>&1`. The truncating `&>log` does exist in 3.2; only the appending form arrives in 4.0.',
  },
  {
    id: 'bash-pipe-both',
    family: 'bash',
    requires: '4.0',
    kind: 'syntax',
    form: 'gap',
    hot: true,
    feature: 'the `|&` shorthand for `2>&1 |`',
    detect: [/syntax error near unexpected token `&'/i],
    fix: '`cmd 2>&1 | next`.',
  },
  {
    id: 'bash-globstar',
    family: 'bash',
    requires: '4.0',
    kind: 'missing-command',
    form: 'gap',
    hot: true,
    feature: '`shopt -s globstar` and recursive `**`',
    detect: [/shopt: globstar: invalid shell option name/i],
    fix: '`find . -type f -print0 | while IFS= read -r -d \'\' f; do ...; done`. Without the option, `**` degrades to `*` and matches one level silently.',
  },
  {
    id: 'bash-parameter-transform',
    family: 'bash',
    requires: '4.4',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: '`${parameter@operator}` transformations',
    detect: [/bad substitution/i],
    fix: '`printf \'%q\' "$v"` is the 3.2-safe quoting form.',
  },
  {
    id: 'bash-coproc',
    family: 'bash',
    requires: '4.0',
    kind: 'missing-command',
    form: 'gap',
    hot: false,
    feature: 'the `coproc` reserved word',
    detect: [/coproc: command not found/i],
    fix: '`exec 3< <(producer)` then `read -u 3`, or a named pipe with a background process.',
  },
  {
    id: 'bash-wait-n',
    family: 'bash',
    requires: '4.3',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: '`wait -n`',
    detect: [/wait: -n: invalid option/i, /wait: usage: wait \[n\]/i],
    fix: '`wait $pid` over the pids, or poll each with `kill -0 $pid 2>/dev/null`. 3.2 has no `wait` options at all.',
  },
  {
    id: 'bash-nameref',
    family: 'bash',
    requires: '4.3',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: '`local -n` and `declare -n` namerefs',
    detect: [/local: -n: invalid option/i],
    fix: '`printf -v "$name" \'%s\' "$value"` writes through a validated identifier.',
  },
  {
    id: 'bash-read-timeout-fraction',
    family: 'bash',
    requires: '4.0',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: 'a fractional `read -t` timeout',
    detect: [/invalid timeout specification/i],
    fix: 'Only whole seconds work in 3.2: `read -t 1`, or `read -t 0` as a poll.',
  },
  {
    id: 'bash-declare-g',
    family: 'bash',
    requires: '4.2',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: '`declare -g`',
    detect: [/declare: -g: invalid option/i],
    fix: 'Assign at top level before the function runs; a plain assignment inside a function updates the global when no local shadows it.',
  },
  {
    id: 'bash-printf-time',
    family: 'bash',
    requires: '4.2',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: '`printf \'%(%s)T\'` strftime formatting',
    detect: [/printf: .\(.: invalid format character/i],
    fix: '`date +%s`, or `date \'+%Y-%m-%d %H:%M:%S\'`.',
  },
  {
    id: 'bash-globasciiranges',
    family: 'bash',
    requires: '4.3',
    kind: 'missing-command',
    form: 'gap',
    hot: false,
    feature: '`shopt -s globasciiranges`',
    detect: [/shopt: globasciiranges: invalid shell option name/i],
    fix: '`export LC_COLLATE=C` before globbing, which restores ASCII range semantics.',
  },
  {
    id: 'bash-inherit-errexit',
    family: 'bash',
    requires: '4.4',
    kind: 'missing-command',
    form: 'gap',
    hot: false,
    feature: '`shopt -s inherit_errexit`',
    detect: [/shopt: inherit_errexit: invalid shell option name/i],
    fix: 'Check the substitution directly: `out=$(cmd) || exit 1`. Without the option a failing substitution yields an empty string even under `set -e`.',
  },
  {
    id: 'bash-epoch-vars',
    family: 'bash',
    requires: '5.0',
    kind: 'behavior',
    form: 'gap',
    hot: false,
    feature: '`$EPOCHSECONDS` and `$EPOCHREALTIME`',
    detect: [],
    fix: '`date +%s`. The variable is unset, so arithmetic on it yields 0 silently; under `set -u` it aborts, so write `${EPOCHSECONDS-}`.',
  },
  {
    id: 'bash-bashpid',
    family: 'bash',
    requires: '4.0',
    kind: 'behavior',
    form: 'gap',
    hot: false,
    feature: '`$BASHPID`',
    detect: [],
    fix: '`$$` is the parent shell and does not change in a subshell; have the subshell report its own pid if it matters.',
  },
  {
    id: 'rg-no-pcre2',
    family: 'ripgrep',
    requires: 'any',
    kind: 'parameter',
    form: 'gap',
    hot: false,
    feature: 'the `-P`/`--pcre2` engine',
    detect: [/PCRE2 is not available in this build/i],
    fix: 'Rewrite the pattern in the default Rust regex dialect: no backreferences, no lookaround, no atomic groups.',
  },
  {
    id: 'rg-multiline',
    family: 'ripgrep',
    requires: 'any',
    kind: 'parameter',
    form: 'default',
    hot: false,
    feature: 'matching across line boundaries',
    detect: [
      /the literal "\\n" is not allowed in a regex/i,
      /Consider enabling multiline mode with the --multiline flag/i,
    ],
    fix: 'Add `-U`; add `--multiline-dotall` when `.` must cross newlines. Without `-U` a pattern cannot cross a newline and quietly reports no match.',
  },
]

/** Compare two dotted versions, treating a missing segment as zero. */
export function compareVersions(left, right) {
  const a = String(left).match(/\d+/g) ?? []
  const b = String(right).match(/\d+/g) ?? []
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    const x = Number(a[index] ?? 0)
    const y = Number(b[index] ?? 0)
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** Every entry for one runtime family. */
export function entriesForFamily(family) {
  return HANDBOOK.filter(entry => entry.family === family)
}

/** The entries worth publishing before a command is written. */
export function hotEntriesForFamily(family, form) {
  return HANDBOOK.filter(entry =>
    entry.family === family && entry.hot === true && (form === undefined || entry.form === form))
}

/**
 * Find the handbook entry that explains a failure.
 * @param family - the runtime family of the failing tool.
 * @param text - the model-visible failure text.
 * @param version - the version the probe reported, or undefined when unknown.
 * @returns the first matching entry, plus whether the running version is older than the feature requires.
 */
export function classifyFailure(family, text, version) {
  for (const entry of entriesForFamily(family)) {
    if (entry.detect.length === 0) continue
    if (!entry.detect.some(pattern => pattern.test(text))) continue
    const lacks = entry.requires === 'any'
      ? true
      : version === undefined
        ? true
        : compareVersions(version, entry.requires) < 0
    return { entry, lacks }
  }
  return undefined
}
