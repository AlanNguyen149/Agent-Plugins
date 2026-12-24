// Resource Guard: a small reader of shell text. It finds each simple command of a
// line (after `&&`, in a pipe, in `$(...)`, in a loop) with the place of every word,
// and leaves out quoted text, comments, here-document bodies and redirections.
// It never runs or changes anything.

export type Word = {
  // The word with its quotes taken off; an expansion is kept as a bare `$`.
  text: string
  start: number
  end: number
}

export type SimpleCommand = readonly Word[]

const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'while', 'until', 'do', 'done', 'fi', 'esac', '!', '{', '}', 'time', 'coproc', 'always'])
const BREAKS = new Set([' ', '\t', '\n', ';', '&', '|', '<', '>', '(', ')'])

export const simpleCommandsOf = (source: string): SimpleCommand[] => {
  const found: SimpleCommand[] = []
  const heredocs: { tag: string; hasTabs: boolean }[] = []
  let at = 0

  const skipBlanks = () => {
    while (source[at] === ' ' || source[at] === '\t' || (source[at] === '\\' && source[at + 1] === '\n')) {
      at += source[at] === '\\' ? 2 : 1
    }
  }

  const skipHeredocs = () => {
    for (const { tag, hasTabs } of heredocs.splice(0)) {
      while (at < source.length) {
        const newline = source.indexOf('\n', at)
        const end = newline === -1 ? source.length : newline
        const line = source.slice(at, end)
        at = Math.min(source.length, end + 1)

        if ((hasTabs ? line.replace(/^\t+/, '') : line) === tag) {
          break
        }
      }
    }
  }

  // From just past an opening bracket to just past the one that closes it.
  const skipBalanced = (open: string, close: string) => {
    let depth = 1

    while (at < source.length && depth > 0) {
      const char = source[at]

      if (char === '\\') {
        at += 2
      } else if (char === "'" || char === '"') {
        const end = source.indexOf(char, at + 1)
        at = end === -1 ? source.length : end + 1
      } else {
        depth += char === open ? 1 : char === close ? -1 : 0
        at += 1
      }
    }
  }

  // At a `$`: an expansion. A command substitution is read for commands of its own.
  const readDollar = (): void => {
    if (source.startsWith('$((', at)) {
      at += 2
      skipBalanced('(', ')')
    } else if (source[at + 1] === '(') {
      at += 2
      readCommands(')')
    } else if (source[at + 1] === '{') {
      at += 2
      skipBalanced('{', '}')
    } else {
      at += 1
    }
  }

  const readDoubleQuotes = (): string => {
    let text = ''
    at += 1

    while (at < source.length && source[at] !== '"') {
      const char = source[at] ?? ''

      if (char === '\\') {
        const escaped = source[at + 1] ?? ''
        text += '$`"\\'.includes(escaped) ? escaped : escaped === '\n' ? '' : char + escaped
        at += 2
      } else if (char === '$') {
        text += '$'
        readDollar()
      } else if (char === '`') {
        text += '$'
        at += 1
        readCommands('`')
      } else {
        text += char
        at += 1
      }
    }
    at += 1

    return text
  }

  const readWord = (stop: string): Word => {
    const start = at
    let text = ''

    while (at < source.length) {
      const char = source[at] ?? ''

      if (char === '\\') {
        text += source[at + 1] === '\n' ? '' : (source[at + 1] ?? '')
        at += 2
      } else if (char === "'") {
        const end = source.indexOf("'", at + 1)
        text += source.slice(at + 1, end === -1 ? source.length : end)
        at = end === -1 ? source.length : end + 1
      } else if (char === '"') {
        text += readDoubleQuotes()
      } else if (char === '$') {
        text += '$'
        readDollar()
      } else if (char === '`') {
        if (stop === '`') {
          break
        }
        text += '$'
        at += 1
        readCommands('`')
      } else if (char === '(' && at > start && source[at + 1] !== ')') {
        // An array (`a=(x y)`) or a glob qualifier (`*(.)`), never a command.
        at += 1
        skipBalanced('(', ')')
      } else if (BREAKS.has(char)) {
        break
      } else {
        text += char
        at += 1
      }
    }

    return { text, start, end: Math.min(at, source.length) }
  }

  const readRedirect = (stop: string) => {
    if (source[at + 1] === '(') {
      // `<(command)`: its output stands for a file.
      at += 2
      readCommands(')')

      return
    }
    const isHeredoc = source.startsWith('<<', at) && source[at + 2] !== '<'
    const hasTabs = isHeredoc && source[at + 2] === '-'

    while ('<>&|-'.includes(source[at] || ' ')) {
      at += 1
    }
    skipBlanks()
    const target = readWord(stop)

    if (isHeredoc) {
      heredocs.push({ tag: target.text, hasTabs })
    }
  }

  function readCommands(stop: string): void {
    let words: Word[] = []
    let openCases = 0
    let isTest = false

    const isAtCommand = () => words.every(word => KEYWORDS.has(word.text))
    const flush = (isKept = true) => {
      if (isKept && words.length > 0) {
        found.push(words)
      }
      words = []
      isTest = false
    }

    while (at < source.length) {
      const char = source[at] ?? ''

      if (stop === '`' && char === '`') {
        at += 1
        break
      }
      if (char === ' ' || char === '\t' || (char === '\\' && source[at + 1] === '\n')) {
        skipBlanks()
      } else if (char === '\n') {
        flush()
        at += 1
        skipHeredocs()
      } else if (char === '#') {
        const end = source.indexOf('\n', at)
        at = end === -1 ? source.length : end
      } else if (isTest && '&|<>()'.includes(char)) {
        at += 1
      } else if (char === '<' || char === '>' || (char === '&' && source[at + 1] === '>')) {
        at += char === '&' ? 1 : 0
        readRedirect(stop)
      } else if (char === ';' || char === '&' || char === '|') {
        flush()
        at += 1
      } else if (char === '(') {
        at += 1

        if (source[at] === '(' && isAtCommand()) {
          at += 1
          skipBalanced('(', ')')
          at += source[at] === ')' ? 1 : 0
        } else if (source[at] === ')') {
          // `name()`: the words so far name a function.
          at += 1
          words = []
        } else {
          readCommands(')')
        }
      } else if (char === ')') {
        at += 1

        if (openCases > 0) {
          // The words before it are a pattern of `case`.
          flush(false)
        } else if (stop === ')') {
          break
        } else {
          flush()
        }
      } else {
        const wasAtCommand = isAtCommand()
        const word = readWord(stop)

        if (/^\d+$/.test(word.text) && (source[at] === '<' || source[at] === '>')) {
          // The number of a redirection: `2>&1`.
          continue
        }
        if (wasAtCommand) {
          openCases += word.text === 'case' ? 1 : word.text === 'esac' ? -1 : 0
          isTest = word.text === '[['
        } else if (word.text === ']]') {
          isTest = false
        }
        words.push(word)
      }
    }
    flush()
  }

  while (at < source.length) {
    readCommands('')
  }

  return found
    .map(words => words.slice(words.findIndex(word => !KEYWORDS.has(word.text))))
    .filter(words => !KEYWORDS.has(words[0]?.text ?? 'do'))
}
