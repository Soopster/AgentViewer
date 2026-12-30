// Code Graph smoke: a real git repository with TypeScript and C# sources, synced into a real SQLite index.
//   bun scripts/codeGraphSmoke.ts
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'code-graph-smoke-')))
process.env.BRUMBY_CODE_GRAPH_DIR = path.join(scratch, 'index')
const repo = path.join(scratch, 'repo')
mkdirSync(repo, { recursive: true })

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
  writeFileSync(path.join(repo, file), text)
}
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' })

write('src/util.ts', 'export function helper(n: number) { return n }\nexport function elsewhere() {}\n')
write(
  'src/service.ts',
  `import { helper as h } from './util'
export class Base { run() {} }
export class Service extends Base {
  go() { h(1); this.step() }
  step() { this.run() }
}
`,
)
write(
  'src/app.ts',
  `import { Service } from './service'
export function main() { const s = new Service(); s.go() }
`,
)
write(
  'Models/Animal.cs',
  `namespace Zoo.Models
{
    public interface IAnimal { void Speak(); }
    public abstract partial class Animal : IAnimal { public abstract void Speak(); }
}
`,
)
write(
  'Models/Animal.Extra.cs',
  `namespace Zoo.Models
{
    public partial class Animal { public void Greet() { Speak(); } }
}
`,
)
write(
  'Models/Dog.cs',
  `using Zoo.Util;
namespace Zoo.Models
{
    public class Dog : Animal { public override void Speak() { Helper.Log("woof"); } }
}
`,
)
write(
  'Util/Helper.cs',
  `namespace Zoo.Util;
public static class Helper
{
    public static void Log(string s) { }
    public static void Log(string s, int n) { }
}
`,
)
write(
  'Program.cs',
  `using Zoo.Models;
using Zoo.Util;
class Program { static void Main() { var d = new Dog(); d.Speak(); Helper.Log("x"); } }
`,
)
write('obj/Generated.cs', 'class Generated { }\n')
write('Models/Thing.g.cs', 'class FromGenerator { }\n')
write(
  'py/shop.py',
  `from util import fmt as format_money
import os.path as osp

class Stock:
    def restock(self):
        pass

class Kiosk(Stock):
    def open_up(self, name, hours):
        self.shut()
        return format_money(name)

    def shut(self):
        self.restock()

def entry():
    s = Kiosk()
    s.open_up("a", 2)
`,
)
write(
  'go/shop.go',
  `package shop

import "fmt"

type Booth struct{}

type Waver interface{ Wave() }

func (s *Booth) Unlock() { s.Lock(); fmt.Println("open") }

func (s *Booth) Lock() {}

func Operate() { sh := &Booth{}; sh.Unlock() }
`,
)
write(
  'rust/shop.rs',
  `use std::collections::{HashMap, BTreeMap as Tree};

pub trait Hailer { fn hail(&self); }

pub struct Stand { n: u32 }

impl Hailer for Stand {
    fn hail(&self) { self.unlatch(); }
}

impl Stand {
    pub fn unlatch(&self) { self.latch(); tidy(1); elsewhere(); }
    fn latch(&self) {}
}

fn tidy(n: u32) {}

pub fn go_round() { let s = Stand { n: 1 }; s.unlatch(); }
`,
)
write('target/debug/build.rs', 'fn generated() {}\n')
write('vendor/dep/dep.go', 'package dep\nfunc Vendored() {}\n')
git('init', '-q')
git('add', '-A')

const index = await import('../lib/codeGraph/index')
const { exploreCodeGraph } = await import('../lib/codeGraph/explore')

const first = await index.syncCodeGraph(repo)
assert.equal(first.removed, 0)
assert.equal(first.parsed, 11, 'every non-generated source file is parsed once')

const { store } = await index.readyCodeGraph(repo, { sync: 'never' })
const status = await index.codeGraphStatus(repo)
assert.ok(status.indexed && status.symbols > 15 && status.edges > 8, `status: ${JSON.stringify(status)}`)
assert.deepEqual(status.languages, { typescript: 3, csharp: 5, python: 1, go: 1, rust: 1 })
assert.ok(!store.files().some((file) => file.path.startsWith('obj/') || file.path.endsWith('.g.cs')), 'build output and generated C# are left out')

const names = (rows: Array<{ node: { qname: string } }>) => rows.map((row) => row.node.qname).sort()

// TypeScript: an aliased import is scope-resolved; `this.run()` reaches the inherited method.
const helper = index.callersOf(store, 'helper')
assert.deepEqual(names(helper.rows), ['Service.go'])
assert.equal(helper.rows[0].heuristic, false, 'a call through an import is not a name-only guess')
assert.deepEqual(names(index.callersOf(store, 'Base.run').rows), ['Service.step'])
assert.equal(index.callersOf(store, 'Base.run').rows[0].heuristic, false, 'inherited member found by scope')
assert.ok(store.edgesFrom(index.resolveSymbol(store, 'Service')[0].id, ['extends']).length === 1, 'Service extends Base')
// `s.go()` goes through a variable of unknown type: found, but marked as a name-only link.
const go = index.callersOf(store, 'Service.go')
assert.deepEqual(names(go.rows), ['main'])
assert.equal(go.rows[0].heuristic, true)
assert.deepEqual(names(index.callersOf(store, 'Service').rows), ['main'], '`new Service()` is a call of the class')

// C#: namespaces, partial types, base lists, arity, `using`.
const dog = index.resolveSymbol(store, 'Zoo.Models.Dog')[0]
assert.deepEqual(
  store.edgesFrom(dog.id, ['extends']).map((edge) => store.node(edge.toId)!.qname),
  ['Zoo.Models.Animal'],
)
const animalKinds = index
  .resolveSymbol(store, 'Zoo.Models.Animal')
  .map((node) => node.path)
  .sort()
assert.deepEqual(animalKinds, ['Models/Animal.Extra.cs', 'Models/Animal.cs'], 'a partial type is one qualified name across files')
const animal = index.resolveSymbol(store, 'Zoo.Models.Animal').find((node) => node.path === 'Models/Animal.cs')!
assert.deepEqual(
  store.edgesFrom(animal.id, ['implements']).map((edge) => store.node(edge.toId)!.qname),
  ['Zoo.Models.IAnimal'],
  'the target being an interface makes it `implements`',
)
assert.deepEqual(
  names(index.callersOf(store, 'Zoo.Models.Animal.Speak').rows).includes('Zoo.Models.Animal.Greet'),
  true,
  'an unqualified call in another half of a partial class',
)
const overloads = index.resolveSymbol(store, 'Zoo.Util.Helper.Log')
assert.equal(overloads.length, 2)
const oneArg = overloads.find((node) => node.arity === 1)!,
  twoArgs = overloads.find((node) => node.arity === 2)!
assert.deepEqual(
  store
    .edgesTo(oneArg.id, ['calls'])
    .map((edge) => store.node(edge.fromId)!.qname)
    .sort(),
  ['Program.Main', 'Zoo.Models.Dog.Speak'],
)
assert.equal(store.edgesTo(twoArgs.id, ['calls']).length, 0, 'arity picks the overload')
assert.ok(names(index.callersOf(store, 'Zoo.Models.Dog').rows).includes('Program.Main'), '`new Dog()` through `using Zoo.Models`')

// Python, Go and Rust: a receiver means "my own members", inheritance comes from the base list, and an
// object of unknown type is found by name and marked as such.
const languages = (qname: string) => index.callersOf(store, qname, 50)
assert.deepEqual(names(languages('Kiosk.shut').rows), ['Kiosk.open_up'], 'Python: self.shut() inside Kiosk')
assert.equal(languages('Kiosk.shut').rows[0].heuristic, false)
assert.deepEqual(names(languages('Stock.restock').rows), ['Kiosk.shut'], 'Python: self.restock() reaches the inherited method')
assert.equal(store.edgesFrom(index.resolveSymbol(store, 'Kiosk')[0].id, ['extends']).length, 1, 'Python: class Kiosk(Stock)')
assert.ok(names(languages('Kiosk.open_up').rows).includes('entry'), 'Python: s.open_up() through a variable')
assert.deepEqual(names(languages('Booth.Lock').rows), ['Booth.Unlock'], 'Go: s.Lock() through the receiver')
assert.equal(languages('Booth.Lock').rows[0].heuristic, false)
assert.ok(
  index.resolveSymbol(store, 'Waver').some((node) => node.kind === 'interface'),
  'Go: interface type',
)
assert.ok(names(languages('Booth').rows).includes('Operate'), 'Go: &Booth{} constructs Booth')
assert.deepEqual(names(languages('Stand.latch').rows), ['Stand.unlatch'], 'Rust: self.latch() inside an impl')
assert.deepEqual(
  store.edgesFrom(index.resolveSymbol(store, 'Stand')[0].id, ['implements']).map((edge) => store.node(edge.toId)!.qname),
  ['Hailer'],
  'Rust: impl Hailer for Stand',
)
assert.ok(names(languages('tidy').rows).includes('Stand.unlatch'), 'Rust: a call of a free function')
assert.ok(!store.files().some((file) => file.path.startsWith('target/') || file.path.startsWith('vendor/')), 'Rust target/ and Go vendor/ are left out')
// A name shared with another language is never a link: Rust's `tidy` and TypeScript's `helper` stay apart.
const tsElsewhere = index.resolveSymbol(store, 'elsewhere').find((node) => node.path === 'src/util.ts')!
assert.equal(store.edgesTo(tsElsewhere.id, ['calls']).length, 0, 'no cross-language name matches')

// Impact walks callers, subclasses and implementers, and says how much of it is name-only.
const impact = index.impactOf(store, 'Zoo.Models.Animal', { depth: 3 })
const affected = impact.affected.map((entry) => entry.node.qname)
assert.ok(affected.includes('Zoo.Models.Dog') && affected.includes('Program.Main'), `impact: ${affected.join(', ')}`)

// Search: camelCase words and exact names.
assert.equal(index.searchSymbols(store, 'Helper', { limit: 3 })[0].node.name, 'Helper')
assert.ok(index.searchSymbols(store, 'step').some((hit) => hit.node.qname === 'Service.step'))

// A second sync with nothing changed parses nothing.
const idle = await index.syncCodeGraph(repo)
assert.equal(idle.parsed, 0)
assert.equal(idle.changed, 0)

// Changing one file reparses only it, and re-resolves what named its symbols.
write('src/util.ts', 'export function helper(n: number) { return n }\nexport function other() {}\n')
const edited = await index.syncCodeGraph(repo)
assert.equal(edited.parsed, 1)
assert.ok(edited.refsResolved >= 1)
assert.deepEqual(names(index.callersOf(store, 'helper').rows), ['Service.go'], 'callers survive an unrelated edit to the callee file')

// Removing a file removes its symbols and the edges that pointed at them.
rmSync(path.join(repo, 'Models/Dog.cs'))
git('add', '-A')
const removal = await index.syncCodeGraph(repo)
assert.equal(removal.removed, 1)
assert.equal(index.resolveSymbol(store, 'Zoo.Models.Dog').length, 0)
assert.equal(
  index.callersOf(store, 'Zoo.Util.Helper.Log').rows.some((row) => row.node.qname === 'Zoo.Models.Dog.Speak'),
  false,
)

// Constructs the vendored grammar cannot parse are rewritten to same-length text first, so a valid file is not reported broken.
write(
  'src/newer.ts',
  "export type Held = { readonly list: readonly import('./util').Thing[] }\nexport const key = (a: string) => `${a}\u0000${a}`\nexport function useIt(x: unknown) { return x as import('./util').Thing[] }\n",
)
write(
  'src/dyn.ts',
  "export async function load() { const m = await import('./util').then(mod => mod.helper); return m(1) }\nexport class Buf { trim() {} }\nexport function clean(s: any) { return s.trim() }\n",
)
git('add', '-A')
await index.syncCodeGraph(repo)
const newer = (await index.codeGraphStatus(repo)).unindexed.map((entry) => entry.path)
assert.ok(!newer.includes('src/newer.ts'), 'import() types and NUL in a template no longer read as syntax errors')
assert.ok(index.resolveSymbol(store, 'Held')[0].signature.includes("import('./util')"), 'a signature shows the code as written, not the rewritten text')
assert.ok(index.resolveSymbol(store, 'useIt').length === 1 && index.resolveSymbol(store, 'Held').length === 1, 'symbols after such constructs are indexed')
assert.equal(index.callersOf(store, 'Buf.trim').rows.length, 0, "x.trim() on an unknown receiver is not a call of the repository's trim")

// Unknown is not clean: a broken file and an oversized one are listed, and explore says callers may be missing.
write('src/broken.ts', 'export function broken( { \n')
write('src/huge.ts', `// ${'x'.repeat(1_100_000)}\n`)
await index.syncCodeGraph(repo)
const damaged = await index.codeGraphStatus(repo)
const byPath = Object.fromEntries(damaged.unindexed.map((entry) => [entry.path, entry.status]))
assert.equal(byPath['src/broken.ts'], 'syntax-errors')
assert.equal(byPath['src/huge.ts'], 'skipped')
assert.equal(damaged.unindexedTotal, 2)

// Explore stays inside its budget and says what it left out.
const text = await exploreCodeGraph(repo, 'Service go step helper Helper Log Animal Speak Greet', { budget: 1_000, limit: 12, sync: 'never' })
assert.ok(text.includes('Service'), text)
assert.ok(text.length < 1_000 + 900, `explore returned ${text.length} characters`)
assert.ok(/could not be indexed/.test(text), 'explore reports files it could not read')
assert.ok(/omitted/.test(text), 'explore reports symbols dropped by the budget')
const none = await exploreCodeGraph(repo, 'zzzQqqq', { sync: 'never' })
assert.equal(none.startsWith('No symbol matches'), true, none.slice(0, 300))

await index.closeCodeGraphs()
rmSync(scratch, { recursive: true, force: true })
console.log('codeGraphSmoke: ok')
process.exit(0)
