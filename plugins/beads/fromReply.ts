import type { ThreadedMessage } from '../../lib/threading'

/** The newest reply's text as a draft issue: its first line as the title, the whole of it below. */
export function seedFromReply(messages: readonly ThreadedMessage[]): { title: string; description: string } | null {
  for (let at = messages.length - 1; at >= 0; at--) {
    const message = messages[at]!
    if (message.role !== 'assistant') continue
    const text = message.blocks
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
      .trim()
    if (!text) continue
    const first =
      text
        .split('\n')
        .map((line) =>
          line
            .replace(/^[#>*\-\s]+/, '')
            .replace(/[*`_]/g, '')
            .trim(),
        )
        .find(Boolean) ?? 'Follow up'
    return { title: first.slice(0, 120), description: text.slice(0, 4000) }
  }
  return null
}
