import { PLATFORMS, syncPlatform } from './sync.js'

const HOST = 'com.soopster.brumby.chats'

async function loadedTab(origin) {
  let [tab] = await chrome.tabs.query({ url: `${origin}/*`, discarded: false })
  tab ??= await chrome.tabs.create({ url: `${origin}/`, active: false })
  for (let waited = 0; waited < 45_000; waited += 250) {
    if ((await chrome.tabs.get(tab.id)).status === 'complete') return tab.id
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('The browser tab did not load.')
}

// Runs inside the site's own page, so the request carries the signed-in session.
// Only a GET of a path on that same origin can be asked for.
async function pageGet(path, wantsToken) {
  const headers = { Accept: 'application/json' }
  if (wantsToken) {
    const session = await fetch('/api/auth/session', { credentials: 'include' })
    const token = session.ok ? (await session.json()).accessToken : null
    if (!token) return { status: 401 }
    headers.Authorization = `Bearer ${token}`
  }
  const response = await fetch(new URL(path, location.origin), { credentials: 'include', redirect: 'error', headers })
  return { status: response.status, body: response.ok ? await response.text() : '' }
}

const getter = (tabId, source) => async (path) => {
  const [reply] = await chrome.scripting.executeScript({ target: { tabId }, func: pageGet, args: [path, source === 'chatgpt'] })
  const { status, body } = reply?.result ?? { status: 0 }
  if (status < 200 || status >= 300) {
    const signedOut = status === 401 || status === 403
    throw Object.assign(
      new Error(
        signedOut
          ? `Sign in to ${PLATFORMS[source].name} in this browser, then try again.`
          : status === 429
            ? 'The site asked us to slow down. Try again later.'
            : `The site answered ${status || 'nothing'}.`,
      ),
      { status },
    )
  }
  return JSON.parse(body)
}

// One message at a time: each waits for its own reply.
function connectHost() {
  const port = chrome.runtime.connectNative(HOST)
  const waiting = []
  port.onMessage.addListener((reply) => waiting.shift()?.resolve(reply))
  port.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message ?? 'Brumby closed the connection.'
    while (waiting.length) waiting.shift().reject(new Error(`${reason} Run: brumby chrome setup`))
  })
  const send = (message) =>
    new Promise((resolve, reject) => {
      waiting.push({ resolve: (reply) => (reply.error ? reject(new Error(reply.error)) : resolve(reply)), reject })
      port.postMessage(message)
    })
  return { send, close: () => port.disconnect() }
}

let running = false

async function sync(source) {
  if (running) return
  running = true
  const say = (text) => {
    void chrome.runtime.sendMessage({ status: text }).catch(() => {})
  }
  let host
  try {
    const name = PLATFORMS[source].name
    say(`Reading ${name}…`)
    host = connectHost()
    const get = getter(await loadedTab(PLATFORMS[source].origin), source)
    const counts = await syncPlatform({
      source,
      get,
      host: host.send,
      progress: ({ checked, copied }) => say(`${name}: ${checked} checked, ${copied} copied…`),
    })
    say(`${name}: ${counts.copied} copied, ${counts.checked - counts.copied - counts.failed} already there${counts.failed ? `, ${counts.failed} failed` : ''}.`)
  } catch (error) {
    say(error.message)
  } finally {
    host?.close()
    running = false
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && message.sync && Object.hasOwn(PLATFORMS, message.sync)) void sync(message.sync)
})
