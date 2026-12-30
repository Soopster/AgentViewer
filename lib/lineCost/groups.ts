// Grouping a Cost of code report by directory or model. Browser-safe: the views
// import this, so it must not reach lib/provenance (Node) through ./model.
import type { CostGroup, FileCost, ModelCost } from './model'

/** Files grouped by their first `depth` directories. */
export function groupFiles(files: FileCost[], depth: number): CostGroup[] {
  const groups = new Map<string, CostGroup & { models: Map<string, number> }>()
  for (const file of files) {
    const parts = file.path.split('/')
    const key = parts.length > 1 ? parts.slice(0, Math.min(Math.max(depth, 1), parts.length - 1)).join('/') + '/' : '(root)'
    const group = groups.get(key) ?? {
      key,
      files: 0,
      edits: 0,
      unpricedEdits: 0,
      spent: 0,
      surviving: 0,
      discarded: 0,
      rewrites: 0,
      topModel: null,
      models: new Map(),
    }
    group.files++
    group.edits += file.edits
    group.unpricedEdits += file.unpricedEdits
    group.spent += file.spent
    group.surviving += file.surviving
    group.discarded += file.discarded
    group.rewrites += file.rewrites
    for (const [model, value] of Object.entries(file.byModel)) group.models.set(model, (group.models.get(model) ?? 0) + value.spent)
    groups.set(key, group)
  }
  return [...groups.values()]
    .map(({ models, ...group }) => {
      let best = -1
      for (const [model, value] of models)
        if (value > best) {
          best = value
          group.topModel = model
        }
      return group
    })
    .sort((a, b) => b.spent - a.spent || a.key.localeCompare(b.key))
}

/** Spend per model across files: which model's work is still in the code. */
export function costByModel(files: FileCost[]): ModelCost[] {
  const models = new Map<string, ModelCost>()
  for (const file of files) {
    for (const [model, value] of Object.entries(file.byModel)) {
      const entry = models.get(model) ?? { model, files: 0, spent: 0, surviving: 0 }
      entry.files++
      entry.spent += value.spent
      entry.surviving += value.surviving
      models.set(model, entry)
    }
  }
  return [...models.values()].sort((a, b) => b.spent - a.spent)
}
