// The code review's reviewer fan-out and merge, as a Coordinator playbook.
import { parseRunPlaybook, type RunPlaybook } from '../agentProtocol'
import type { WorkflowPack } from '../plugins/workflowPacks'

const task = (key: string, title: string, detail: string, role: 'lead' | 'teammate' = 'teammate', dependsOn?: string[]) => ({
  key,
  title,
  detail,
  role,
  dependsOn,
})
const reviewer = (key: string, title: string, lens: string) =>
  task(
    key,
    title,
    `For {{args}}, review the diff against its base as the ${title.toLowerCase()} reviewer: ${lens} Report only findings the diff supports, each with a severity (P0 to P3), file and line, why it matters and a suggested fix. Do not edit files.`,
  )

const review: RunPlaybook = parseRunPlaybook({
  name: 'ce-review',
  description: 'Compound Engineering review: independent reviewer lenses, then one merged report.',
  argsHint: 'What to review (branch, base ref or PR), and the plan it implements, if there is one.',
  maxAgents: 5,
  phases: [
    {
      title: 'Review',
      tasks: [
        reviewer('correctness', 'Correctness', 'logic errors, edge cases, state and error handling.'),
        reviewer('testing', 'Testing', 'missing or weak tests, and claims of behaviour nothing verifies.'),
        reviewer(
          'maintainability',
          'Maintainability',
          'needless complexity, duplication, dead code and repository standards (CODING_STANDARDS.md, CLAUDE.md, AGENTS.md).',
        ),
        reviewer('security', 'Security', 'authorization, injection, secrets and unsafe handling of untrusted input.'),
      ],
    },
    {
      title: 'Report',
      tasks: [
        task(
          'merge',
          'Merge the findings',
          'For {{args}}, check each reported finding against the code, drop what does not hold, merge duplicates and order by severity. If docs/solutions/ holds a learning that applies, cite it. Give a verdict: Ready to merge, Ready with fixes, or Not ready. Do not apply fixes.',
          'lead',
          ['correctness', 'testing', 'maintainability', 'security'],
        ),
      ],
    },
  ],
})

export const COMPOUND_PACK: WorkflowPack = {
  id: 'compound-engineering',
  title: 'Compound Engineering',
  version: '1.0.0',
  description: 'The code-review fan-out as a Coordinator playbook.',
  sources: ['https://github.com/EveryInc/compound-engineering-plugin'],
  playbooks: [review],
}
