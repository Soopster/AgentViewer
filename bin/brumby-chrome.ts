// `brumby chrome setup | host`: the Chrome extension that copies Claude.ai
// and ChatGPT conversations into Brumby, and the host Chrome starts for it.
import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { archiveDirectory } from '../lib/archive/store'
import { serveSync } from '../lib/chatSync/host'

const HOST_NAME = 'com.soopster.brumby.chats'
const EXTENSION = fileURLToPath(new URL('../editors/chrome-chat-sync', import.meta.url))
const run = promisify(execFile)

/** Chrome derives an unpacked extension's id from the key in its manifest. */
async function extensionId(): Promise<string> {
  const { key } = JSON.parse(await readFile(path.join(EXTENSION, 'manifest.json'), 'utf8')) as { key: string }
  const digest = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32)
  return [...digest].map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join('')
}

const MAC = ['Google/Chrome', 'Chromium', 'BraveSoftware/Brave-Browser', 'Microsoft Edge']
const LINUX = ['google-chrome', 'chromium', 'BraveSoftware/Brave-Browser', 'microsoft-edge']

function hostDirectories(): string[] {
  const home = homedir()
  if (process.platform === 'darwin') return MAC.map((browser) => path.join(home, 'Library/Application Support', browser, 'NativeMessagingHosts'))
  if (process.platform === 'win32') return [path.join(archiveDirectory(), 'chrome')]
  return LINUX.map((browser) => path.join(home, '.config', browser, 'NativeMessagingHosts'))
}

async function setup() {
  const windows = process.platform === 'win32'
  const directory = path.join(archiveDirectory(), 'chrome')
  await mkdir(directory, { recursive: true })
  // Chrome gives the host its own environment, so a custom archive folder is written in.
  const archive = process.env.BRUMBY_ARCHIVE_DIR
  const wrapper = path.join(directory, windows ? 'host.bat' : 'host.sh')
  const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
  // Chrome's children may not read protected folders such as ~/Documents, where a
  // checkout often lives: the host is bundled into the archive folder instead.
  const script = path.join(directory, 'host.js')
  await run(process.execPath, ['build', fileURLToPath(import.meta.url), '--target=bun', `--outfile=${script}`])
  await writeFile(
    wrapper,
    windows
      ? `@echo off\r\n${archive ? `set "BRUMBY_ARCHIVE_DIR=${archive}"\r\n` : ''}"${process.execPath}" "${script}" host\r\n`
      : `#!/bin/sh\n${archive ? `export BRUMBY_ARCHIVE_DIR=${quote(archive)}\n` : ''}exec ${quote(process.execPath)} ${quote(script)} host\n`,
  )
  await chmod(wrapper, 0o755)
  const manifest = JSON.stringify(
    { name: HOST_NAME, description: 'Brumby chat sync', path: wrapper, type: 'stdio', allowed_origins: [`chrome-extension://${await extensionId()}/`] },
    null,
    2,
  )
  for (const target of hostDirectories()) {
    await mkdir(target, { recursive: true })
    await writeFile(path.join(target, `${HOST_NAME}.json`), manifest)
  }
  if (windows) {
    const file = path.join(hostDirectories()[0], `${HOST_NAME}.json`)
    for (const browser of ['Google\\Chrome', 'Chromium', 'Microsoft\\Edge']) {
      await run('reg', ['add', `HKCU\\Software\\${browser}\\NativeMessagingHosts\\${HOST_NAME}`, '/ve', '/t', 'REG_SZ', '/d', file, '/f'])
    }
  }
  console.log(`Host installed. To add the extension:
  1. Open chrome://extensions and turn on Developer mode.
  2. Choose "Load unpacked" and select ${EXTENSION}
  3. Sign in to claude.ai or chatgpt.com, click the extension and press Sync.
Synced conversations appear under "Imported chats".`)
}

const [command] = process.argv.slice(2)
if (command === 'host') {
  await serveSync(process.stdin, (frame) => {
    process.stdout.write(frame)
  })
} else if (command === 'setup') {
  await setup()
} else {
  console.log('Usage: brumby chrome setup    install the host and show how to add the extension')
  process.exitCode = command && command !== 'help' && command !== '--help' ? 2 : 0
}
