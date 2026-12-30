// Lexical similarity, shared by the Coordinator (near-duplicate tasks, context search) and Correction Memory
// (clustering corrections into rules). Deliberately not embeddings: no model, no network, deterministic.

const SEARCH_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'for',
  'is',
  'are',
  'was',
  'were',
  'be',
  'with',
  'this',
  'that',
  'it',
  'as',
  'at',
  'by',
  'from',
  'not',
  'but',
  'has',
  'have',
])

export function searchTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((token) => token.length > 1 && !SEARCH_STOPWORDS.has(token))
}

/** Symmetric 0..1 overlap between two token sets. */
export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let intersection = 0
  for (const token of a) if (b.has(token)) intersection += 1
  const union = a.size + b.size - intersection
  return union === 0 ? 0 : intersection / union
}

/** Asymmetric relevance score for a search query against a longer document. */
export function queryOverlapScore(queryTokens: Set<string>, docTokens: Set<string>): number {
  if (!queryTokens.size || !docTokens.size) return 0
  let hits = 0
  for (const token of queryTokens) if (docTokens.has(token)) hits += 1
  return hits === 0 ? 0 : hits / Math.sqrt(docTokens.size)
}
