export const TRAITS = [
  { id: 'company', label: 'Company', earnedBy: 'Settled conversations' },
  { id: 'curiosity', label: 'Curiosity', earnedBy: 'Transcript interactions' },
  { id: 'craft', label: 'Craft', earnedBy: 'Check categories passed' },
  { id: 'grit', label: 'Grit', earnedBy: 'Check categories recovered' },
  { id: 'bond', label: 'Bond', earnedBy: 'Feed and Play' },
] as const

export type Traits = Record<(typeof TRAITS)[number]['id'], number>
export const EMPTY_TRAITS: Readonly<Traits> = { company: 0, curiosity: 0, craft: 0, grit: 0, bond: 0 }
