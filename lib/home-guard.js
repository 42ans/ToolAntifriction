/**
 * The PowerShell `$HOME` lesson, enforced before a command runs.
 *
 * A real incident: a temporary test directory was to be removed, and `$home`
 * was assigned the intended temporary path first. `$HOME` is a read-only
 * automatic variable. The assignment fails as a non-terminating error, the
 * variable keeps naming the real user profile, and the remaining statements
 * still run. `Remove-Item -Recurse -Force $home` therefore aimed at the profile.
 *
 * Two rules come from it:
 *
 * - A direct assignment to `$HOME` is rejected. It can never take effect, and a
 *   command that depends on its failure is built on the wrong value.
 * - A recursive removal of the user profile root or its contents is rejected,
 *   whether the path is named through `$HOME`, `$env:USERPROFILE`, `~`, or a
 *   literal path. Enumeration of the profile into a removal is rejected too.
 *
 * The inspection is deliberately conservative. It recognises a command only
 * when the dangerous target is visible in that command: a direct variable or
 * literal path, without evaluating expressions, aliases, or scripts. Anything
 * it cannot prove is left to the runtime. A false denial would block legitimate
 * work, so only shapes that are unmistakably the profile root are rejected.
 */

import { homedir } from 'node:os'

/** Assignment operators that write to a variable, including `+=` and `++`. */
const ASSIGN_HOME = /\$(?:\{\s*(?:(?:global|local|script|private|using):)?home\s*\}|(?:(?:global|local|script|private|using):)?home\b)\s*(?:\?\?=|[+\-*/%]?=|\+\+|--)/i

/** Cmdlets and aliases that delete the paths named by their arguments. */
const REMOVAL_COMMANDS = new Set(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir'])

/** Cmdlets and aliases that enumerate the items under a path. */
const ENUMERATION_COMMANDS = new Set(['get-childitem', 'gci', 'dir', 'ls', 'childitem'])

/** Remove-Item parameters that take a value and are not path targets. */
const REMOVAL_OTHER_VALUE_PARAMS = new Set([
  'filter', 'include', 'exclude', 'credential', 'stream',
  'erroraction', 'ea', 'warningaction', 'wa', 'informationaction', 'infa',
  'errorvariable', 'ev', 'warningvariable', 'wv', 'informationvariable', 'iv',
  'outvariable', 'ov', 'outbuffer', 'ob', 'pipelinevariable', 'pv',
  'progressaction',
])

/** Get-ChildItem parameters that take a value and are not path targets. */
const ENUMERATION_OTHER_VALUE_PARAMS = new Set([
  'filter', 'include', 'exclude', 'depth', 'attributes',
  'credential', 'stream',
  'erroraction', 'ea', 'warningaction', 'wa', 'informationaction', 'infa',
  'errorvariable', 'ev', 'warningvariable', 'wv', 'informationvariable', 'iv',
  'outvariable', 'ov', 'outbuffer', 'ob', 'pipelinevariable', 'pv',
  'progressaction',
])

/** Parameter names that accept a path, including the LiteralPath alias. */
const PATH_PARAMS = new Set(['path', 'literalpath', 'pspath'])

/** Characters that end a bare word. */
const WORD_BREAK = new Set([
  ' ', '\t', '\r', '\n', '\f', '\v', '\u00a0',
  ';', '|', '&', '{', '}', '(', ')', ',', "'", '"', '$', '#', '=',
])

/** Markers used while reducing an argument to the shape of its path. */
const MARK = '\uE000'
const END = '\uE001'
const HOME = `${MARK}HOME${END}`
const PROFILE = `${MARK}PROFILE${END}`
const OTHER_VAR = `${MARK}VAR${END}`
const LITERAL_DOLLAR = '\uE002'
const MARKER = new RegExp(`${MARK}[A-Z]+${END}`, 'g')

/**
 * Split PowerShell source into the tokens this guard reasons about.
 * Strings, here-strings, and comments are kept out of the token stream.
 * @param source - the command text.
 * @returns tokens and the source ranges occupied by comments.
 */
function lexPowerShell(source) {
  const tokens = []
  const comments = []
  const length = source.length
  let index = 0

  while (index < length) {
    const char = source[index]

    if (char === '\r') {
      index += 1
      continue
    }
    if (char === '\n') {
      tokens.push({ type: 'newline', start: index, end: index + 1 })
      index += 1
      continue
    }
    if (char === ' ' || char === '\t' || char === '\f' || char === '\v' || char === '\u00a0') {
      index += 1
      continue
    }
    // A backtick at the end of a line continues the same statement.
    if (char === '`' && (source[index + 1] === '\n' || (source[index + 1] === '\r' && source[index + 2] === '\n'))) {
      index += source[index + 1] === '\r' ? 3 : 2
      continue
    }
    if (char === '#' || (char === '<' && source[index + 1] === '#')) {
      const start = index
      if (char === '#') {
        while (index < length && source[index] !== '\n') index += 1
      } else {
        index += 2
        while (index < length && !(source[index] === '#' && source[index - 1] === '>')) index += 1
        if (index < length) index += 1
      }
      comments.push([start, index])
      continue
    }
    // Here-strings open with @' or @" followed by a newline.
    if (
      char === '@'
      && (source[index + 1] === "'" || source[index + 1] === '"')
      && (source[index + 2] === '\n' || (source[index + 2] === '\r' && source[index + 3] === '\n'))
    ) {
      const quote = source[index + 1]
      const start = index
      let bodyStart = index + 2
      if (source[bodyStart] === '\r') bodyStart += 1
      bodyStart += 1
      let lineStart = bodyStart
      let closeStart = -1
      let closeEnd = -1
      while (lineStart <= length) {
        let lineEnd = source.indexOf('\n', lineStart)
        if (lineEnd === -1) lineEnd = length
        if (source.startsWith(`${quote}@`, lineStart)) {
          closeStart = lineStart
          closeEnd = lineStart + 2
          break
        }
        if (lineEnd === length) break
        lineStart = lineEnd + 1
      }
      const end = closeStart === -1 ? length : closeEnd
      tokens.push({
        type: 'string',
        expandable: quote === '"',
        text: source.slice(bodyStart, closeStart === -1 ? length : closeStart),
        start,
        end,
      })
      index = end
      continue
    }
    if (char === "'") {
      const start = index
      let text = ''
      index += 1
      while (index < length) {
        if (source[index] === "'") {
          if (source[index + 1] === "'") {
            text += "'"
            index += 2
            continue
          }
          index += 1
          break
        }
        text += source[index]
        index += 1
      }
      tokens.push({ type: 'string', expandable: false, text, start, end: index })
      continue
    }
    if (char === '"') {
      const start = index
      let text = ''
      index += 1
      while (index < length) {
        if (source[index] === '`' && index + 1 < length) {
          const next = source[index + 1]
          // A backtick-escaped dollar is literal, not a variable reference.
          text += next === '$' ? LITERAL_DOLLAR : next
          index += 2
          continue
        }
        if (source[index] === '"') {
          if (source[index + 1] === '"') {
            text += '"'
            index += 2
            continue
          }
          index += 1
          break
        }
        text += source[index]
        index += 1
      }
      tokens.push({ type: 'string', expandable: true, text, start, end: index })
      continue
    }
    if (char === '$') {
      const start = index
      if (source[index + 1] === '{') {
        const close = source.indexOf('}', index + 2)
        const end = close === -1 ? length : close + 1
        tokens.push({
          type: 'variable',
          name: source.slice(index + 2, close === -1 ? length : close).trim().toLowerCase(),
          start,
          end,
        })
        index = end
        continue
      }
      if (source[index + 1] === '(') {
        tokens.push({ type: 'symbol', value: '(', start, end: index + 2 })
        index += 2
        continue
      }
      let cursor = index + 1
      if (cursor < length && /[A-Za-z_]/.test(source[cursor])) {
        while (cursor < length && /[A-Za-z0-9_]/.test(source[cursor])) cursor += 1
        if (source[cursor] === ':' && cursor + 1 < length && /[A-Za-z0-9_?]/.test(source[cursor + 1])) {
          cursor += 1
          while (cursor < length && /[A-Za-z0-9_?]/.test(source[cursor])) cursor += 1
        }
        tokens.push({ type: 'variable', name: source.slice(index + 1, cursor).toLowerCase(), start, end: cursor })
        index = cursor
        continue
      }
      if (cursor < length && /[?^$]/.test(source[cursor])) {
        tokens.push({ type: 'variable', name: source[cursor], start, end: cursor + 1 })
        index = cursor + 1
        continue
      }
      tokens.push({ type: 'word', text: '$', start, end: cursor })
      index = cursor
      continue
    }
    if (char === '&' || char === '|') {
      if (source[index + 1] === char) {
        tokens.push({ type: 'symbol', value: char + char, start: index, end: index + 2 })
        index += 2
      } else {
        tokens.push({ type: 'symbol', value: char, start: index, end: index + 1 })
        index += 1
      }
      continue
    }
    if ('{}()[],;='.includes(char)) {
      tokens.push({ type: 'symbol', value: char, start: index, end: index + 1 })
      index += 1
      continue
    }
    // A bare word: a command name, parameter, number, or unquoted argument.
    const start = index
    while (index < length && !WORD_BREAK.has(source[index])) {
      if (source[index] === '`' && index + 1 < length) {
        index += 2
        continue
      }
      index += 1
    }
    if (index === start) {
      index += 1
      continue
    }
    tokens.push({ type: 'word', text: source.slice(start, index), start, end: index })
  }

  return { tokens, comments }
}

/** Blank out strings and comments while preserving positions and newlines. */
function maskNonCode(source, lexed) {
  const chars = source.split('')
  const blank = (start, end) => {
    for (let index = start; index < end; index += 1) {
      if (chars[index] !== '\n' && chars[index] !== '\r') chars[index] = ' '
    }
  }
  for (const token of lexed.tokens) {
    if (token.type === 'string') blank(token.start, token.end)
  }
  for (const [start, end] of lexed.comments) blank(start, end)
  return chars.join('')
}

/** The cmdlet name without a module qualifier, lowercased. */
function commandName(word) {
  const lower = word.toLowerCase()
  const slash = lower.lastIndexOf('\\')
  return slash === -1 ? lower : lower.slice(slash + 1)
}

/** Collect the arguments of one command up to the next statement or pipeline. */
function readArguments(tokens, start, source) {
  const args = []
  let current
  let parens = 0
  let braces = 0

  const flush = () => {
    if (current === undefined) return
    current.raw = source.slice(current.start, current.end)
    args.push(current)
    current = undefined
  }
  const append = token => {
    if (current === undefined) current = { tokens: [], start: token.start, end: token.end }
    current.tokens.push(token)
    current.end = token.end
  }

  for (let index = start; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.type === 'newline') {
      if (parens === 0 && braces === 0) {
        flush()
        break
      }
      continue
    }
    if (token.type === 'symbol') {
      const value = token.value
      if (parens === 0 && braces === 0) {
        if (value === ';' || value === '|' || value === '&&' || value === '||' || value === '&') {
          flush()
          break
        }
        if (value === ')' || value === '}') {
          flush()
          break
        }
        if (value === ',') {
          flush()
          continue
        }
        if (value === '(' || value === '{') {
          // A new bracket after whitespace starts a new argument; one attached
          // to the previous word is part of that word's expression.
          if (current !== undefined && token.start > current.end) flush()
          if (current === undefined) current = { tokens: [], start: token.start, end: token.end }
          current.tokens.push(token)
          current.end = token.end
          if (value === '(') parens += 1
          else braces += 1
          continue
        }
      }
      if (value === '(') {
        append(token)
        parens += 1
        continue
      }
      if (value === ')') {
        if (parens === 0) {
          flush()
          break
        }
        parens -= 1
        append(token)
        continue
      }
      if (value === '{') {
        append(token)
        braces += 1
        continue
      }
      if (value === '}') {
        if (braces === 0) {
          flush()
          break
        }
        braces -= 1
        append(token)
        continue
      }
      append(token)
      continue
    }
    if (parens === 0 && braces === 0) {
      if (current !== undefined && token.start > current.end) flush()
      if (current === undefined) current = { tokens: [], start: token.start, end: token.end }
      current.tokens.push(token)
      current.end = token.end
    } else {
      append(token)
    }
  }
  flush()
  return args
}

/** Parse a standalone argument value, such as the part attached after `-Path:`. */
function argumentFromText(text) {
  const lexed = lexPowerShell(text)
  const args = readArguments(lexed.tokens, 0, text)
  return args[0] ?? { tokens: [], raw: text }
}

/** A parameter name and any attached value, when an argument is one. */
function parameterOf(raw) {
  const match = /^-([A-Za-z][A-Za-z0-9]*)(?::(.*))?$/.exec(raw)
  if (match === null) return undefined
  return { name: match[1].toLowerCase(), attached: match[2] }
}

/** Remove-Item's switch parameters and their aliases, lowercased. */
const REMOVAL_SWITCH_PARAMS = [
  'recurse', 'force', 'whatif', 'wi', 'confirm', 'cf', 'verbose', 'vb',
  'debug', 'db', 'usetransaction', 'usetx',
]

/** Whether a parameter name is one of Remove-Item's own switches. */
function isRemovalSwitch(name) {
  return REMOVAL_SWITCH_PARAMS.some(known => known.startsWith(name))
}

/** Whether a switch or attached switch value asks for recursion. */
function isRecurse(arg) {
  const raw = arg.raw.trim()
  if (!/^-r/i.test(raw)) return false
  const parameter = parameterOf(raw)
  if (parameter === undefined) return false
  if (!'recurse'.startsWith(parameter.name)) return false
  if (parameter.attached === undefined) return true
  return !/^(?:\$false|false|0)$/i.test(parameter.attached.trim())
}

/**
 * Parse the arguments of Remove-Item and its aliases.
 * @returns the recursion flag and every value that names a path to remove.
 */
function removalArguments(args, cmdlet) {
  let recursive = false
  let whatIf = false
  const targets = []
  let optionsEnded = false

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    const raw = arg.raw.trim()
    if (raw.length === 0) continue
    if (!optionsEnded && raw === '--') {
      optionsEnded = true
      continue
    }
    if (!optionsEnded && raw.startsWith('-') && raw.length > 1 && !/^-\d/.test(raw)) {
      if (isRecurse(arg)) {
        recursive = true
        continue
      }
      const parameter = parameterOf(raw)
      if (parameter === undefined) {
        // A Unix-style short flag cluster reaches a native rm on other platforms.
        if (cmdlet === 'rm' && /^-[A-Za-z]{1,5}$/.test(raw) && /[rR]/.test(raw)) recursive = true
        continue
      }
      const name = parameter.name
      if (PATH_PARAMS.has(name)) {
        if (parameter.attached !== undefined && parameter.attached.length > 0) {
          targets.push({ raw: parameter.attached, arg: argumentFromText(parameter.attached) })
          continue
        }
        const next = args[index + 1]
        if (next !== undefined && !(next.raw.trim().startsWith('-') && parameterOf(next.raw.trim()) !== undefined)) {
          targets.push({ raw: next.raw.trim(), arg: next })
          index += 1
        }
        continue
      }
      if (REMOVAL_OTHER_VALUE_PARAMS.has(name)) {
        if (parameter.attached === undefined && args[index + 1] !== undefined) index += 1
        continue
      }
      if (name === 'wi' || 'whatif'.startsWith(name)) {
        whatIf = parameter.attached === undefined || !/^(?:\$false|false|0)$/i.test(parameter.attached.trim())
        continue
      }
      // Another switch of Remove-Item, or a short native flag. A short flag
      // cluster reaches a native rm on other platforms; Remove-Item's own
      // switches are excluded so that Force is never read as recursive.
      if (
        cmdlet === 'rm'
        && !isRemovalSwitch(name)
        && /^-[A-Za-z]{1,5}$/.test(raw)
        && /[rR]/.test(raw)
      ) {
        recursive = true
      }
      continue
    }
    targets.push({ raw, arg })
  }
  return { recursive, whatIf, targets }
}

/** Path targets of a Get-ChildItem call, without evaluating nested expressions. */
function enumerationTargets(args) {
  const targets = []
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index].raw.trim()
    if (raw.length === 0) continue
    if (raw.startsWith('-') && raw.length > 1 && !/^-\d/.test(raw)) {
      const parameter = parameterOf(raw)
      if (parameter === undefined) continue
      if (PATH_PARAMS.has(parameter.name)) {
        if (parameter.attached !== undefined && parameter.attached.length > 0) {
          targets.push({ raw: parameter.attached, arg: argumentFromText(parameter.attached) })
          continue
        }
        const next = args[index + 1]
        if (next !== undefined && !next.raw.trim().startsWith('-')) {
          targets.push({ raw: next.raw.trim(), arg: next })
          index += 1
        }
        continue
      }
      if (ENUMERATION_OTHER_VALUE_PARAMS.has(parameter.name)) {
        if (parameter.attached === undefined && args[index + 1] !== undefined) index += 1
      }
      continue
    }
    targets.push({ raw, arg: args[index] })
  }
  return targets
}

/** The role a variable plays when it names a directory root. */
function variableRole(name) {
  const lower = name.trim().toLowerCase()
  if (lower === 'home' || /^(?:global|local|script|private|using):home$/.test(lower)) return 'home'
  if (lower === 'env:userprofile' || lower === 'env:home') return 'profile'
  return undefined
}

/** Symbolic text for the inside of a double-quoted string. */
function symbolizeExpandable(text) {
  let out = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === LITERAL_DOLLAR) {
      out += '$'
      continue
    }
    if (char !== '$') {
      out += char
      continue
    }
    const next = text[index + 1]
    if (next === '(') return undefined
    if (next === '{') {
      const close = text.indexOf('}', index + 2)
      if (close === -1) return undefined
      const role = variableRole(text.slice(index + 2, close))
      out += role === 'home' ? HOME : role === 'profile' ? PROFILE : OTHER_VAR
      index = close
      continue
    }
    const match = /^([A-Za-z_][A-Za-z0-9_]*(?::[A-Za-z0-9_?]+)?)/.exec(text.slice(index + 1))
    if (match === null) {
      out += '$'
      continue
    }
    const role = variableRole(match[1])
    out += role === 'home' ? HOME : role === 'profile' ? PROFILE : OTHER_VAR
    index += match[1].length
  }
  return out
}

/**
 * Reduce one argument to a symbolic path shape.
 * @returns the shape and whether it started with an unquoted tilde.
 */
function symbolizeArgument(arg) {
  const tokens = arg.tokens
  // A target wrapped in parentheses or in an array subexpression is still the
  // same target: ($HOME), $( $HOME ), and @($HOME) all reduce to $HOME.
  if (tokens.length >= 2) {
    const first = tokens[0]
    const last = tokens[tokens.length - 1]
    if (last.type === 'symbol' && last.value === ')') {
      const wrappedInParens = first.type === 'symbol' && first.value === '('
      const wrappedInArray = first.type === 'word' && first.text === '@'
        && tokens[1]?.type === 'symbol' && tokens[1].value === '('
      if (wrappedInParens || wrappedInArray) {
        let depth = 0
        let closesAtEnd = true
        for (let index = wrappedInArray ? 1 : 0; index < tokens.length; index += 1) {
          const token = tokens[index]
          if (token.type !== 'symbol') continue
          if (token.value === '(') depth += 1
          else if (token.value === ')') {
            depth -= 1
            if (depth === 0 && index !== tokens.length - 1) {
              closesAtEnd = false
              break
            }
          }
        }
        if (closesAtEnd && depth === 0) {
          return symbolizeArgument({ tokens: tokens.slice(wrappedInArray ? 2 : 1, -1) })
        }
      }
    }
  }
  let out = ''
  for (const token of tokens) {
    if (token.type === 'symbol') {
      if (token.value === '(' || token.value === ')' || token.value === '{' || token.value === '}') return undefined
      out += token.value
      continue
    }
    if (token.type === 'variable') {
      const role = variableRole(token.name)
      out += role === 'home' ? HOME : role === 'profile' ? PROFILE : OTHER_VAR
      continue
    }
    if (token.type === 'word') {
      out += token.text
      continue
    }
    if (token.type === 'string') {
      if (!token.expandable) {
        out += token.text
        continue
      }
      const expanded = symbolizeExpandable(token.text)
      if (expanded === undefined) return undefined
      out += expanded
    }
  }
  const first = tokens[0]
  return { shape: out, unquotedTilde: first?.type === 'word' && first.text.startsWith('~') }
}

/** The profile root or everything inside it, as written after a marker. */
function markerShape(shape, marker) {
  if (!shape.startsWith(marker)) return undefined
  const rest = shape.slice(marker.length)
  if (rest === '' || /^[\\/]+$/.test(rest)) return 'root'
  if (/^[\\/]+\.(?:[\\/]+)?$/.test(rest)) return 'root'
  if (/^[\\/]+\*[\\/]*$/.test(rest)) return 'contents'
  if (/^[\\/]+\.(?:[\\/]+)?\*[\\/]*$/.test(rest)) return 'contents'
  return undefined
}

/** Normalise a literal path for comparison with the home directory. */
function normaliseLiteral(path) {
  return path.trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

/**
 * Classify what one argument would hand to Remove-Item.
 * @returns 'root', 'contents', or undefined when the argument is not the profile.
 */
function targetShape(info, options) {
  if (info === undefined) return undefined
  const { shape, unquotedTilde } = info
  for (const marker of [HOME, PROFILE]) {
    const kind = markerShape(shape, marker)
    if (kind !== undefined) return kind
  }
  if (unquotedTilde) {
    const kind = markerShape(shape, '~')
    if (kind !== undefined) return kind
  }
  // A literal path is compared only when the argument contains no variables.
  if (typeof options.home === 'string' && options.home.length > 0 && !new RegExp(`${MARK}|${LITERAL_DOLLAR}`).test(shape)) {
    const home = normaliseLiteral(options.home)
    if (home.length > 0 && !/^[a-z]:$/.test(home)) {
      const literal = normaliseLiteral(shape)
      if (literal === home) return 'root'
      if (literal === `${home}\\*`) return 'contents'
    }
  }
  return undefined
}

/** Whether a target is the current pipeline item rather than a fixed path. */
function isPipelineItem(info) {
  if (info === undefined) return false
  return info.shape === OTHER_VAR || new RegExp(`^${OTHER_VAR}\\.(?:FullName|PSPath|Path|Name)$`, 'i').test(info.shape)
}

/**
 * Decide whether a PowerShell command carries the profile hazard.
 * @param command - the command argument of a pwsh call.
 * @param options - `home` overrides the literal home directory for tests.
 * @returns the matched rule, or undefined when the command is left alone.
 */
export function inspectPowerShellCommand(command, options = {}) {
  if (typeof command !== 'string' || command.trim().length === 0) return undefined
  const lexed = lexPowerShell(command)
  const code = maskNonCode(command, lexed)

  // Any direct assignment to $HOME is a non-terminating failure that leaves the
  // variable naming the real profile. Nothing else in the command can rely on
  // the assigned value, so the whole command is rejected.
  if (ASSIGN_HOME.test(code)) return { rule: 'assign-home' }

  const tokens = lexed.tokens
  let atCommandStart = true
  let enumeratesProfile = false
  let previous

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.type === 'newline') {
      atCommandStart = true
      enumeratesProfile = false
      previous = token
      continue
    }
    if (token.type === 'symbol') {
      const value = token.value
      if (value === ';' || value === '&&' || value === '||' || value === '&' || value === '(' || value === ')') {
        atCommandStart = true
        enumeratesProfile = false
        previous = token
        continue
      }
      if (value === '{' || value === '}') {
        // A script block inside a pipeline keeps the pipeline input it filters.
        atCommandStart = true
        previous = token
        continue
      }
      if (value === '|') {
        atCommandStart = true
        previous = token
        continue
      }
      if (value === '=') {
        // The right-hand side of an assignment is another command position.
        if (previous?.type === 'variable') {
          atCommandStart = true
          enumeratesProfile = false
        }
        previous = token
        continue
      }
      if (value === ',') {
        previous = token
        continue
      }
      atCommandStart = false
      previous = token
      continue
    }
    if (!atCommandStart) {
      previous = token
      continue
    }
    if (token.type !== 'word') {
      atCommandStart = false
      previous = token
      continue
    }

    const name = commandName(token.text)
    atCommandStart = false
    if (ENUMERATION_COMMANDS.has(name)) {
      const args = readArguments(tokens, index + 1, command)
      for (const target of enumerationTargets(args)) {
        const kind = targetShape(symbolizeArgument(target.arg), options)
        if (kind !== undefined) enumeratesProfile = true
      }
    } else if (REMOVAL_COMMANDS.has(name)) {
      const args = readArguments(tokens, index + 1, command)
      const { recursive, whatIf, targets } = removalArguments(args, name)
      if (whatIf) continue
      for (const target of targets) {
        const kind = targetShape(symbolizeArgument(target.arg), options)
        if (kind === 'contents') return { rule: 'delete-home-contents' }
        if (kind === 'root' && recursive) return { rule: 'delete-home-root' }
      }
      if (
        enumeratesProfile
        && (targets.length === 0 || targets.every(target => isPipelineItem(symbolizeArgument(target.arg))))
      ) {
        return { rule: 'delete-home-pipeline' }
      }
    }
    previous = token
  }
  return undefined
}

/** The model-facing explanation attached to a denial. */
const DENIALS = {
  'assign-home': [
    'Blocked before execution by DSH Tool Antifriction: the command assigns to `$HOME`, a read-only automatic variable naming the user profile.',
    'Variable names are case-insensitive, so `$home` is the same variable.',
    'The assignment fails as a non-terminating error, `$HOME` keeps the profile path, and the remaining statements still run.',
    'No statement in this call was executed.',
    'Use a different variable name such as `$tempDir`, point it at the temporary directory created for the task, resolve the target, and confirm the target stays below the temporary root before a recursive delete.',
  ],
  'delete-home-root': [
    'Blocked before execution by DSH Tool Antifriction: the command recursively deletes the user profile directory.',
    '`$HOME` is a read-only automatic variable naming the real profile. An assignment to it fails without stopping the command, so the profile path stays in place and later statements still run.',
    'This call was not executed.',
    'A cleanup target is the explicit temporary directory created for the task. Resolve the target and confirm it stays below the temporary root before a recursive delete.',
  ],
  'delete-home-contents': [
    'Blocked before execution by DSH Tool Antifriction: the command deletes the contents of the user profile directory.',
    '`$HOME` is a read-only automatic variable naming the real profile. An assignment to it fails without stopping the command, so the profile path stays in place and later statements still run.',
    'This call was not executed.',
    'A cleanup target is the explicit temporary directory created for the task. Resolve the target and confirm it stays below the temporary root before a recursive delete.',
  ],
  'delete-home-pipeline': [
    'Blocked before execution by DSH Tool Antifriction: the command enumerates the user profile directory and pipes the result into a removal.',
    '`$HOME` is a read-only automatic variable naming the real profile. Deleting the profile root or its contents is outside any temporary cleanup.',
    'This call was not executed.',
    'A cleanup target is the explicit temporary directory created for the task. Resolve the target and confirm it stays below the temporary root before a recursive delete.',
  ],
}

/**
 * The explanation for a matched rule.
 * @param rule - the rule returned by `inspectPowerShellCommand`.
 * @returns one paragraph of model-facing text.
 */
export function homeGuardMessage(rule) {
  return DENIALS[rule].join(' ')
}

/**
 * Install the pre-execute gate.
 * @param ctx - the plugin context.
 * @param current - reads the current validated config.
 * @param options - `home` overrides the literal home directory for tests.
 */
export function attachHomeGuard(ctx, current, options = {}) {
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (current().homeDirectoryGuard !== true) return next()
    if (exec.name !== 'pwsh') return next()
    const verdict = inspectPowerShellCommand(exec.arguments?.command, {
      home: options.home === undefined ? homedir() : options.home,
    })
    if (verdict === undefined) return next()
    if (exec.signal?.aborted === true) return next()
    return {
      kind: 'deny',
      reason: homeGuardMessage(verdict.rule),
      info: { name: 'AntifrictionHomeGuard', code: 'ANTIFRICTION_UNSAFE_HOME' },
    }
  })
}
