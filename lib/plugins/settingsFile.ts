// The plugin enablement choice on disk (.agent-viewer-data/plugins.json), shared
// by the TUI and the web daemon on one machine. Written temp-and-rename: a torn
// write reads back as unparseable JSON, which would silently turn every plugin
// back on.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { decodePluginSettings, DEFAULT_PLUGIN_SETTINGS, type PluginSettings } from './enablement'

/** Resolved per call: smokes and the TUI chdir into a workspace after loading modules. */
export function pluginSettingsPath(): string {
  // Smokes that exercise every provider point this at an empty file, so a
  // user's own switches do not change what they test.
  if (process.env.AGENT_VIEWER_PLUGIN_SETTINGS) return process.env.AGENT_VIEWER_PLUGIN_SETTINGS
  return path.join(/* turbopackIgnore: true */ process.cwd(), '.agent-viewer-data', 'plugins.json')
}

// Provider hooks share the latest parsed settings. Check file identity on
// every read so a switch saved by another renderer takes effect immediately.
let cached: { file: string; stamp: string; settings: PluginSettings } | undefined
export function readPluginSettingsFile(file = pluginSettingsPath()): PluginSettings {
  try {
    const stat = statSync(/* turbopackIgnore: true */ file, { bigint: true, throwIfNoEntry: false })
    if (!stat) return DEFAULT_PLUGIN_SETTINGS
    const stamp = `${stat.dev}:${stat.ino}:${stat.ctimeNs}:${stat.mtimeNs}:${stat.size}`
    if (cached?.file === file && cached.stamp === stamp) return cached.settings
    const settings = decodePluginSettings(JSON.parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8')))
    cached = { file, stamp, settings }
    return settings
  } catch {
    return DEFAULT_PLUGIN_SETTINGS
  }
}

export function writePluginSettingsFile(settings: PluginSettings, file = pluginSettingsPath()): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temp, `${JSON.stringify(decodePluginSettings(settings), null, 2)}\n`)
  renameSync(temp, file)
  cached = undefined
}
