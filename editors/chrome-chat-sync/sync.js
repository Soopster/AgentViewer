// What to ask each site for, and in what order. No browser APIs here: `get`
// fetches a path on the site, `host` talks to Brumby.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const PAGE = 50
const MAX_PAGES = 200

const stamp = (value) => (typeof value === 'number' ? value * 1000 : Date.parse(value) || 0)

export const PLATFORMS = {
  'claude-ai': {
    name: 'Claude.ai',
    origin: 'https://claude.ai',
    async *pages(get) {
      const organizations = await get('/api/organizations')
      for (const organization of Array.isArray(organizations) ? organizations : []) {
        if (!UUID.test(organization.uuid)) continue
        // An API-only organization has no chats and answers 403.
        if (organization.capabilities && !organization.capabilities.includes('chat')) continue
        const base = `/api/organizations/${organization.uuid}`
        for (let page = 0; page < MAX_PAGES; page += 1) {
          const body = await get(`${base}/chat_conversations_v2?limit=${PAGE}&offset=${page * PAGE}`)
          const list = Array.isArray(body) ? body : (body.data ?? body.chat_conversations ?? [])
          yield list
            .filter((chat) => UUID.test(chat.uuid))
            .map((chat) => ({
              id: chat.uuid,
              updatedAt: stamp(chat.updated_at),
              path: `${base}/chat_conversations/${chat.uuid}?tree=True&rendering_mode=messages&consistency=strong&render_all_tools=true&include_inline_comparison=true`,
            }))
          if (body.has_more === false || list.length < PAGE) break
        }
      }
    },
  },
  chatgpt: {
    name: 'ChatGPT',
    origin: 'https://chatgpt.com',
    async *pages(get) {
      for (const archived of [false, true]) {
        for (let page = 0; page < MAX_PAGES; page += 1) {
          const body = await get(`/backend-api/conversations?offset=${page * PAGE}&limit=${PAGE}&order=updated&is_archived=${archived}`)
          const list = body.items ?? []
          yield list
            .filter((chat) => UUID.test(chat.id))
            .map((chat) => ({ id: chat.id, updatedAt: stamp(chat.update_time), path: `/backend-api/conversation/${chat.id}` }))
          if (list.length < PAGE) break
        }
      }
    },
  },
}

/** Copies the conversations Brumby does not already have in their current form. */
export async function syncPlatform({ source, get, host, progress = () => {}, pause = () => new Promise((resolve) => setTimeout(resolve, 1000)) }) {
  const counts = { checked: 0, copied: 0, failed: 0 }
  for await (const page of PLATFORMS[source].pages(get)) {
    if (!page.length) continue
    const { wanted } = await host({ type: 'wanted', source, items: page.map(({ id, updatedAt }) => ({ id, updatedAt })) })
    const ids = new Set(wanted)
    counts.checked += page.length
    for (const chat of page.filter((entry) => ids.has(entry.id))) {
      await pause()
      try {
        const detail = await get(chat.path)
        // ChatGPT's conversation body does not name itself.
        await host({ type: 'chat', source, chat: source === 'chatgpt' ? { conversation_id: chat.id, ...detail } : detail })
        counts.copied += 1
      } catch (error) {
        // A refusal for the whole account or too many requests: stop rather than hammer.
        if (error.status === 401 || error.status === 403 || error.status === 429) throw error
        counts.failed += 1
      }
      progress(counts)
    }
    progress(counts)
  }
  return counts
}
