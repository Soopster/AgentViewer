// `brumby beads <verb>`: the issue tracker from a shell, without a daemon. Agents
// drive it; people can too. Human-readable by default, `--json` for programs.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  beadDetail,
  beadLine,
  boardColumns,
  graphLayout,
  indexBeads,
  parseQuickAdd,
  primeText,
  readyBeads,
  searchBeads,
  timeline,
  closers,
  BEAD_TYPES,
  type Bead,
  type BeadBoard,
  type BeadGate,
} from '../lib/beads/model'
import { drawGraph } from '../lib/beads/graphText'
import { distillFormula, parseDuration } from '../lib/beads/formulas'
import { importBeads, resolveBeadId, type BeadOperation } from '../lib/beads/operations'
import { applyToRepo, beadsRoot, changeBoard, readBoardFile, readFormulas, saveFormula } from '../lib/beads/store'
import { attendDispatch, beadsCommand, checkGates, coordinateEpic, dispatchBead } from '../lib/beads/service'

const USAGE = `Usage: brumby beads <verb> [options]

  ready | blocked | list [query] [--all]      what can start, what waits, everything
  show <id>
  create "title" [--type ${BEAD_TYPES.join('|')}] [--priority 0-4] [--description text]
         [--parent id] [--blocked-by id,id] [--discovered-from id] [--label a,b]
         [--gate human|timer|gh:pr] [--for 2h] [--pr 12]
  claim <id> [--force] | release <id> | reopen <id>
  close <id> [--reason text] [--failed]
  update <id> [--title t] [--priority n] [--type t] [--description d] [--label a,b] [--parent id]
  comment <id> "text"        defer <id> [--for 3d]        remove <id>
  dep add <id> <blocker> [--kind blocks|waits-for|conditional-blocks|related|discovered-from|duplicates|supersedes]
  dep rm <id> <blocker>
  formulas | pour <formula> [--var k=v]... [--parent id] [--wisp]
  distill <epic> <name> | squash <epic> --summary text | burn <epic> | compact [--days 30]
  gates                      check pull request gates with gh
  graph [epic] | stats | prime
  dispatch <id> [--provider claude] | coordinate <epic> [--provider claude]
  export | import <file>     JSONL, one issue per line

Options: --cwd dir  --as name  --session provider:id  --json
`

type Flags = Record<string, string[]>
function parse(argv: string[]) {
  const words: string[] = [],
    flags: Flags = {}
  for (let at = 0; at < argv.length; at++) {
    const item = argv[at]!
    if (!item.startsWith('--')) {
      words.push(item)
      continue
    }
    const equals = item.indexOf('=')
    const name = item.slice(2, equals < 0 ? undefined : equals),
      inline = equals < 0 ? undefined : item.slice(equals + 1)
    if (['json', 'all', 'force', 'failed', 'wisp', 'help'].includes(name)) {
      flags[name] = ['true']
      continue
    }
    const value = inline ?? argv[++at]
    if (value === undefined) throw new UsageError(`--${name} needs a value`)
    ;(flags[name] ??= []).push(value)
  }
  return { words, flags }
}
class UsageError extends Error {}

export async function runBeadsCli(argv: string[], out: (text: string) => void = (text) => process.stdout.write(`${text}\n`)): Promise<number> {
  try {
    const { words, flags } = parse(argv)
    const [verb, ...rest] = words
    if (!verb || verb === 'help' || flags.help) {
      out(USAGE)
      return verb || flags.help ? 0 : 2
    }
    const flag = (name: string) => flags[name]?.at(-1)
    const need = (value: string | undefined, what: string) => {
      if (!value) throw new UsageError(`${verb} needs ${what}`)
      return value
    }
    const root = await beadsRoot(path.resolve(flag('cwd') ?? process.cwd()))
    const separator = flag('session')?.indexOf(':') ?? -1
    const session =
      separator > 0 ? { provider: flag('session')!.slice(0, separator), sessionId: flag('session')!.slice(separator + 1), at: Date.now() } : undefined
    const by = flag('as') ?? session?.provider ?? 'cli'
    const json = Boolean(flags.json)
    const board = async (): Promise<BeadBoard> => (await readBoardFile(root)) ?? { version: 1, prefix: 'bd', issues: [], events: [] }
    const list = async (pick: (issues: Bead[]) => Bead[], empty: string) => {
      const current = await board(),
        index = indexBeads(current.issues),
        picked = pick(current.issues)
      out(
        json
          ? JSON.stringify(picked.map((bead) => ({ ...bead, state: index.state.get(bead.id), blockedBy: index.blockers.get(bead.id) })))
          : picked.map((bead) => beadLine(bead, index)).join('\n') || empty,
      )
    }
    const apply = async (operation: BeadOperation) => {
      const { board: next, result } = await applyToRepo(root, operation, by)
      out(json ? JSON.stringify({ ...result, issue: next.issues.find((bead) => bead.id === result.id) }) : result.message)
    }
    const labels = flag('label')?.split(',')
    const priority = flag('priority') === undefined ? undefined : Number(flag('priority'))
    const type = flag('type') as Bead['type'] | undefined
    switch (verb) {
      case 'ready':
        await list((issues) => readyBeads(issues), 'Nothing is ready.')
        break
      case 'blocked':
        await list((issues) => {
          const index = indexBeads(issues)
          return issues.filter((bead) => index.state.get(bead.id) === 'blocked')
        }, 'Nothing is blocked.')
        break
      case 'list':
        await list((issues) => {
          const index = indexBeads(issues)
          return searchBeads(issues, rest.join(' ')).filter((bead) => flags.all || index.state.get(bead.id) !== 'closed')
        }, 'No issues.')
        break
      case 'show': {
        const current = await board(),
          index = indexBeads(current.issues),
          bead = resolveBeadId(current, need(rest[0], 'an id'))
        out(json ? JSON.stringify({ ...bead, state: index.state.get(bead.id), blockedBy: index.blockers.get(bead.id) }) : beadDetail(bead, index))
        break
      }
      case 'create': {
        const quick = parseQuickAdd(need(rest.join(' ').trim() || undefined, 'a title'))
        const kind = flag('gate') as BeadGate['kind'] | undefined
        const gate: BeadGate | undefined = kind
          ? {
              kind,
              ...(kind === 'timer' ? { until: Date.now() + parseDuration(flag('for') ?? '1h') } : {}),
              ...(kind === 'gh:pr' ? { ref: need(flag('pr'), '--pr') } : {}),
            }
          : undefined
        await apply({
          type: 'create',
          session,
          issue: {
            title: quick.title,
            type: type ?? quick.type,
            priority: priority ?? quick.priority,
            labels: labels ?? quick.labels,
            parent: flag('parent') ?? quick.parent,
            description: flag('description'),
            blockedBy: flag('blocked-by')?.split(','),
            discoveredFrom: flag('discovered-from'),
            gate,
          },
        })
        break
      }
      case 'claim':
        await apply({ type: 'claim', id: need(rest[0], 'an id'), session, force: Boolean(flags.force) })
        break
      case 'release':
      case 'reopen':
      case 'remove':
        await apply({ type: verb, id: need(rest[0], 'an id') })
        break
      case 'close':
        await apply({ type: 'close', id: need(rest[0], 'an id'), reason: flag('reason'), failed: Boolean(flags.failed), session })
        break
      case 'update':
        await apply({
          type: 'update',
          id: need(rest[0], 'an id'),
          patch: { title: flag('title'), description: flag('description'), priority, type, labels, parent: flag('parent') },
        })
        break
      case 'comment':
        await apply({ type: 'comment', id: need(rest[0], 'an id'), text: need(rest.slice(1).join(' '), 'text') })
        break
      case 'defer':
        await apply({ type: 'defer', id: need(rest[0], 'an id'), until: flag('for') ? Date.now() + parseDuration(flag('for')!) : undefined })
        break
      case 'dep': {
        const id = need(rest[1], 'two ids'),
          on = need(rest[2], 'two ids')
        if (rest[0] === 'add') await apply({ type: 'dep-add', id, on, dep: flag('kind') as never })
        else if (rest[0] === 'rm' || rest[0] === 'remove') await apply({ type: 'dep-remove', id, on })
        else throw new UsageError('dep add|rm <id> <blocker>')
        break
      }
      case 'formulas': {
        const found = await readFormulas(root)
        out(
          json
            ? JSON.stringify(found)
            : [
                ...found.formulas.map(
                  (item) =>
                    `${item.formula}  ${item.description ?? ''}${Object.keys(item.vars ?? {})
                      .map((name) => ` --var ${name}=…`)
                      .join('')}`,
                ),
                ...found.problems.map((problem) => `! ${problem}`),
              ].join('\n'),
        )
        break
      }
      case 'pour': {
        const vars = Object.fromEntries(
          (flags.var ?? []).map((item) => {
            const at = item.indexOf('=')
            if (at < 1) throw new UsageError('--var is name=value')
            return [item.slice(0, at), item.slice(at + 1)]
          }),
        )
        await apply({ type: 'pour', formula: need(rest[0], 'a formula'), vars, parent: flag('parent'), wisp: Boolean(flags.wisp) })
        break
      }
      case 'distill': {
        const current = await board(),
          epic = resolveBeadId(current, need(rest[0], 'an epic'))
        out(`Saved ${await saveFormula(root, distillFormula(current.issues, epic.id, need(rest[1], 'a formula name')))}`)
        break
      }
      case 'squash':
        await apply({ type: 'squash', id: need(rest[0], 'an epic'), summary: need(flag('summary'), '--summary') })
        break
      case 'burn':
        await apply({ type: 'burn', id: need(rest[0], 'an epic') })
        break
      case 'compact':
        await apply({ type: 'compact', olderThanDays: Number(flag('days') ?? 30) })
        break
      case 'gates':
        out((await checkGates(root)).result.message)
        break
      case 'graph': {
        const current = await board(),
          index = indexBeads(current.issues)
        const layout = graphLayout(current.issues, index, { root: rest[0] ? resolveBeadId(current, rest[0]).id : undefined })
        if (json) {
          out(JSON.stringify(layout))
          break
        }
        const drawn = drawGraph(layout, (id) => `${id} ${index.byId.get(id)!.title}`)
        out(
          [
            ...drawn.rows.map((row) =>
              row
                .map((cell) => cell.text)
                .join('')
                .trimEnd(),
            ),
            ...(layout.critical.length ? ['', `Critical path: ${layout.critical.join(' → ')}`] : []),
            ...(layout.loose.length ? ['', 'No dependencies:', ...layout.loose.map((id) => beadLine(index.byId.get(id)!, index))] : []),
          ].join('\n') || 'No open issues.',
        )
        break
      }
      case 'stats': {
        const current = await board(),
          index = indexBeads(current.issues),
          columns = boardColumns(current.issues, index)
        const value = {
          ready: columns.ready.length,
          blocked: columns.blocked.length,
          active: columns.active.length,
          closed: columns.closed.length,
          timeline: timeline(current.issues),
          closers: closers(current.issues),
        }
        out(json ? JSON.stringify(value) : `ready ${value.ready} · blocked ${value.blocked} · in progress ${value.active} · done ${value.closed}`)
        break
      }
      case 'prime':
        out(primeText((await board()).issues, { command: beadsCommand(), cwd: root, session }))
        break
      case 'dispatch':
      case 'coordinate': {
        let turn: Promise<void> | undefined
        const result = await (verb === 'dispatch'
          ? dispatchBead(root, need(rest[0], 'an id'), flag('provider') ?? 'claude', beadsCommand(), (started) => {
              turn = started
            })
          : coordinateEpic(root, need(rest[0], 'an epic'), flag('provider') ?? 'claude', null, (started) => {
              turn = started
            }))
        out(
          json
            ? JSON.stringify({ ...result.result, session: result.session })
            : `${result.result.message}\n${result.session.provider}:${result.session.sessionId}\nThis process stays ${verb === 'dispatch' ? 'until the turn ends' : 'while the team works; stop it to stop the team'}.`,
        )
        if (turn) await attendDispatch(root, result.result.id!, result.session, turn, (text) => process.stderr.write(`${text}\n`))
        break
      }
      case 'export':
        out((await board()).issues.map((bead) => JSON.stringify(bead)).join('\n'))
        break
      case 'import': {
        const lines = (await readFile(need(rest[0], 'a file'), 'utf8')).split('\n').filter((line) => line.trim())
        const incoming = lines.map((line, at) => {
          try {
            return JSON.parse(line) as unknown
          } catch {
            throw new Error(`Line ${at + 1} is not JSON`)
          }
        })
        const { value } = await changeBoard(root, (target) => importBeads(target, incoming, { by, now: Date.now() }))
        out(`Imported ${value} issues; ${incoming.length - value} already existed.`)
        break
      }
      default:
        throw new UsageError(`Unknown verb "${verb}"`)
    }
    return 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`${message}${error instanceof UsageError ? `\n\n${USAGE}` : ''}\n`)
    return error instanceof UsageError ? 2 : 1
  }
}

if (import.meta.main) {
  const code = await runBeadsCli(process.argv.slice(2))
  process.exitCode = code
  // Provider runtimes stay warm after a turn and would keep a finished dispatch alive forever.
  if (process.argv[2] === 'dispatch') process.stdout.write('', () => process.exit(code))
}
