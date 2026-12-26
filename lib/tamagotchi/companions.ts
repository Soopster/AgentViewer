type Voice = { hatch: string; fail: string; recovery: string; pat: string }
type Species = {
  name: string
  species: string
  accent: 'green' | 'cyan' | 'violet' | 'amber'
  art: readonly string[]
  voice: Voice
}

const LEGACY: Species = {
  name: 'Pip',
  species: 'Puffball',
  accent: 'violet',
  art: ['    ▄▄    ', ' ▄██████▄ ', '█  {x}   █', '▀████████▀', '  ▀    ▀  '],
  voice: { hatch: 'Oh! There you are.', fail: 'We have time to try again.', recovery: 'That calls for a tiny dance.', pat: 'More of that, please.' },
}
const SPECIES = [
  {
    name: 'Wick',
    species: 'Lantern beetle',
    accent: 'amber',
    art: ['  ╲    ╱  ', '  ╭────╮  ', '╺━│ {x}│━╸', '╺━╰─▓▓─╯━╸', '    ▒▒    '],
    voice: { hatch: 'Light’s on. Where to?', fail: 'I’ll keep the light on.', recovery: 'Now we’re glowing.', pat: 'I’m all lit up!' },
  },
  {
    name: 'Flick',
    species: 'Paper kite',
    accent: 'cyan',
    art: ['    ╱╲    ', '  ╱    ╲  ', ' ◀  {x} ▶ ', '  ╲    ╱  ', '    ╲╱~   '],
    voice: { hatch: 'A little breeze, please.', fail: 'A snag. We’ll untangle it.', recovery: 'Back in the air!', pat: 'That put some wind in me.' },
  },
  {
    name: 'Crimp',
    species: 'Pocket rover',
    accent: 'green',
    art: ['   ┬  ┬   ', ' ╔═╧══╧═╗ ', ' ║  {x} ║ ', ' ╚══════╝ ', ' ▓▓    ▓▓ '],
    voice: { hatch: 'Wheels down. Ready.', fail: 'Taking the scenic route.', recovery: 'All wheels turning.', pat: 'Affection received.' },
  },
  {
    name: 'Sel',
    species: 'Moon moth',
    accent: 'violet',
    art: [' ╲      ╱ ', ' ▄█▄  ▄█▄ ', '███{x}███', ' ▀█▀██▀█▀ ', '    ▀▀    '],
    voice: { hatch: 'Is that the moon?', fail: 'Even the moon has phases.', recovery: 'Look at you shine.', pat: 'My wings are fluttering.' },
  },
] as const satisfies readonly Species[]

export function companionIdentity(seed: number | undefined) {
  const species: Species = seed === undefined ? LEGACY : SPECIES[seed % SPECIES.length]!
  const roll = seed === undefined ? 0 : (seed >>> 8) % 100
  const rarity = roll < 68 ? 'Common' : roll < 94 ? 'Rare' : 'Starlit'
  const iridescent = seed !== undefined && ((seed >>> 2) & 0x3f) === 42
  return { ...species, rarity, iridescent }
}
