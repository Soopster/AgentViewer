// `brumby lsp install <code|cursor|windsurf|vsix>`: puts the Agent blame
// extension (editors/vscode-agent-blame) into a VS Code-family editor. The
// extension is packed into a .vsix here, by hand (a .vsix is a zip with a
// manifest), so installing needs no packaging tool, and it records this copy's
// language server so the editor starts the same version it was installed from.
// The editor's own CLI does the install; without one, the .vsix path is
// printed with how to install it from the editor.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const EXTENSION_DIR = fileURLToPath(new URL('../editors/vscode-agent-blame/', import.meta.url))
const SERVER_SCRIPT = fileURLToPath(new URL('./brumby-lsp.mjs', import.meta.url))
const EDITORS = {
  code: { name: 'VS Code', cli: 'code', app: '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code' },
  cursor: { name: 'Cursor', cli: 'cursor', app: '/Applications/Cursor.app/Contents/Resources/app/bin/cursor' },
  windsurf: { name: 'Windsurf', cli: 'windsurf', app: '/Applications/Windsurf.app/Contents/Resources/app/bin/windsurf' },
}

// ── A store-only zip ─────────────────────────────────────────────────────────

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** A zip of `entries` ({ name, data }), uncompressed. */
export function zip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt32LE(0, 10)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt32LE(0, 12)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, data)
    centrals.push(central, nameBytes)
    offset += 30 + nameBytes.length + data.length
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...centrals, end])
}

const xml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The extension as a .vsix, starting `node` + `script` as its language server. */
export function buildVsix({ node = process.execPath, script = SERVER_SCRIPT } = {}) {
  const manifest = JSON.parse(readFileSync(path.join(EXTENSION_DIR, 'package.json'), 'utf8'))
  const files = readdirSync(EXTENSION_DIR).filter((name) => /\.(js|json|md)$/.test(name) && name !== 'server.json')
  const entries = files.map((name) => ({ name: `extension/${name}`, data: readFileSync(path.join(EXTENSION_DIR, name)) }))
  entries.push({ name: 'extension/server.json', data: Buffer.from(JSON.stringify({ node, script }, null, 2)) })
  const vsixManifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(manifest.name)}" Version="${xml(manifest.version)}" Publisher="${xml(manifest.publisher)}" />
    <DisplayName>${xml(manifest.displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(manifest.description)}</Description>
    <Categories>Other</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(manifest.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
  </Assets>
</PackageManifest>
`
  const contentTypes =
    '<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json" /><Default Extension=".js" ContentType="application/javascript" /><Default Extension=".md" ContentType="text/markdown" /><Default Extension=".vsixmanifest" ContentType="text/xml" /></Types>\n'
  return {
    id: `${manifest.publisher}.${manifest.name}`,
    version: manifest.version,
    data: zip([
      { name: '[Content_Types].xml', data: Buffer.from(contentTypes) },
      { name: 'extension.vsixmanifest', data: Buffer.from(vsixManifest) },
      ...entries,
    ]),
  }
}

function editorCli(editor) {
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', [editor.cli], { encoding: 'utf8' })
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim().split(/\r?\n/)[0]
  return process.platform === 'darwin' && existsSync(editor.app) ? editor.app : null
}

function main(args) {
  const target = args[0]
  const outIndex = args.indexOf('--out')
  const extensionsDir = args.includes('--extensions-dir') ? args[args.indexOf('--extensions-dir') + 1] : null
  if (!target || (!EDITORS[target] && target !== 'vsix')) {
    console.error('Usage: brumby lsp install <code|cursor|windsurf|vsix> [--out <file.vsix>]')
    return 2
  }
  const vsix = buildVsix()
  const out =
    outIndex >= 0 && args[outIndex + 1]
      ? path.resolve(args[outIndex + 1])
      : path.join(mkdtempSync(path.join(os.tmpdir(), 'agent-blame-')), `${vsix.id}-${vsix.version}.vsix`)
  writeFileSync(out, vsix.data)
  if (target === 'vsix') {
    console.log(out)
    return 0
  }
  const editor = EDITORS[target]
  const cli = editorCli(editor)
  if (!cli) {
    console.log(`${editor.name}'s command-line tool (${editor.cli}) was not found. Built ${out}`)
    console.log(`Install it from ${editor.name}: Extensions view → ··· → Install from VSIX…`)
    return 1
  }
  const result = spawnSync(cli, [...(extensionsDir ? ['--extensions-dir', extensionsDir] : []), '--install-extension', out, '--force'], { encoding: 'utf8' })
  if (result.status !== 0) {
    console.error(`${editor.name} could not install ${out}:\n${(result.stderr || result.stdout || '').trim()}`)
    return 1
  }
  console.log(`Installed Agent blame into ${editor.name}. Reload its window (Developer: Reload Window), with Brumby running (brumby --daemon).`)
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exitCode = main(process.argv.slice(2))
