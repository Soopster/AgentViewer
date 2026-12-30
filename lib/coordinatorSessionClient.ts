import { chmod, mkdir, writeFile, rename } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { COORD_TOOL_SPECS } from './coordinatorToolContract.mjs'
import type { ExternalProtocolIdentity } from './agentProtocol'

// Materialized beside a private binding, so installed/standalone builds do not
// depend on a source-tree bin path. Credentials never enter the model prompt.
const READ_ONLY_TOOL_NAMES = COORD_TOOL_SPECS.filter((spec) => !('request_id' in spec.fields)).map((spec) => spec.name)
const CLIENT_SOURCE = `import { readFile } from 'node:fs/promises';
const [bindingPath, tool, json = '{}'] = process.argv.slice(2);
try {
  if (!bindingPath || !tool) throw new Error('Usage: client.mjs binding.json coord_tool JSON_arguments');
  const binding = JSON.parse(await readFile(bindingPath, 'utf8'));
  const args = JSON.parse(json);
  if (!${JSON.stringify(READ_ONLY_TOOL_NAMES)}.includes(tool) && !(tool === 'coord_read_inbox' && (args.acknowledge === false || args.unresolved === true)) && !args.request_id) {
    throw new Error('Supply request_id on the first mutation and reuse it with identical arguments on retry');
  }
  let response;
  try { response = await fetch(binding.url + '/participant', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + binding.token },
    body: JSON.stringify({ runId: binding.runId, agentId: binding.agentId, tool, args }),
  }); } catch {
    throw new Error('Coordinator bridge connection failed. Check that the existing app/host is running and this shell can access its local network. A submitted mutation may have applied: inspect coord_status and coord_read_inbox before retrying with the identical arguments and request_id. Do not create or join a replacement run.');
  }
  let result;
  try { result = await response.json(); } catch {
    throw new Error('Coordinator bridge returned an unreadable response (HTTP ' + response.status + '). A submitted mutation may have applied: reconcile coord_status and coord_read_inbox, then retry only with the identical arguments and request_id.');
  }
  if (!response.ok) throw new Error(result.text || result.error || 'Coordinator request failed');
  process.stdout.write(result.text + '\\n');
} catch (error) { process.stderr.write(String(error.message) + '\\n'); process.exitCode = 1; }
`
const shellQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`

/**
 * Whether a shell command is exactly one call of the session client: the
 * host-supplied prefix, one coord_* tool name, and at most one single-quoted
 * argument. Nothing can follow or be substituted inside single quotes, so a
 * command that passes can only do what this participant's own credential
 * allows — which the Coordinator authorizes on every call anyway. Anything
 * else (a second command, a redirect, another quoting style) does not match.
 */
export function isCoordinatorClientInvocation(command: unknown, clientCommand: string): boolean {
  if (typeof command !== 'string' || !command.startsWith(`${clientCommand} `)) return false
  return /^coord_[a-z_]+(?: '(?:[^']|'\\'')*')?$/.test(command.slice(clientCommand.length + 1))
}

export async function writeCoordinatorSessionClient(directory: string, url: string, identity: ExternalProtocolIdentity): Promise<string> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const key = createHash('sha256').update(`${identity.runId}:${identity.agentId}`).digest('hex').slice(0, 32)
  const client = path.join(directory, 'client.mjs')
  const binding = path.join(directory, `${key}.json`)
  const clientTemp = `${client}.${randomUUID()}.tmp`
  const bindingTemp = `${binding}.${randomUUID()}.tmp`
  await writeFile(clientTemp, CLIENT_SOURCE, { mode: 0o600 })
  await rename(clientTemp, client)
  await writeFile(bindingTemp, JSON.stringify({ url, ...identity }), { mode: 0o600 })
  await rename(bindingTemp, binding)
  await chmod(binding, 0o600)
  return `${shellQuote(process.execPath)} ${shellQuote(client)} ${shellQuote(binding)}`
}
