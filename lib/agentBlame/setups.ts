// How to connect each editor to `agent-viewer lsp` (agent blame as hovers and
// code lenses). Data both Agent blame views draw; pure and browser-safe. Each
// entry says what that editor actually shows, because hover and lens support
// differs and a setup that silently shows nothing reads as broken.

export type AgentBlameSetup = {
  id: string
  editor: string
  /** Where the snippet goes. */
  file: string
  snippet: string
  /** What this editor shows, and anything to know first. */
  notes: string[]
}

const COMMAND = ['npx', '-y', '@soopster/agent-viewer', 'lsp']

export const AGENT_BLAME_COMMAND = COMMAND.join(' ')

export const AGENT_BLAME_SETUPS: readonly AgentBlameSetup[] = [
  {
    id: 'neovim',
    editor: 'Neovim (0.11+)',
    file: 'init.lua',
    snippet: [
      "vim.lsp.config('agent_blame', {",
      `  cmd = { ${COMMAND.map(part => `'${part}'`).join(', ')} },`,
      "  root_markers = { '.git' },",
      '})',
      "vim.lsp.enable('agent_blame')",
      '-- Code lenses: refresh them as you move between buffers.',
      "vim.api.nvim_create_autocmd({ 'BufEnter', 'BufWritePost' }, { callback = function() vim.lsp.codelens.refresh({ bufnr = 0 }) end })",
    ].join('\n'),
    notes: ['K shows the hover; lenses appear above each run of agent-written lines.', 'With no filetypes listed it attaches to every buffer in a git repository.'],
  },
  {
    id: 'helix',
    editor: 'Helix',
    file: '~/.config/helix/languages.toml',
    snippet: [
      '[language-server.agent-blame]',
      'command = "npx"',
      'args = ["-y", "@soopster/agent-viewer", "lsp"]',
      '',
      '[[language]]',
      'name = "typescript"',
      'language-servers = ["typescript-language-server", "agent-blame"]',
    ].join('\n'),
    notes: ['Add "agent-blame" to each language you want it in, after that language\'s own server.', 'Helix shows hovers from every server; it has no code lenses.'],
  },
  {
    id: 'sublime',
    editor: 'Sublime Text (LSP package)',
    file: 'Preferences → Package Settings → LSP → Settings',
    snippet: [
      '{',
      '  "clients": {',
      '    "agent-blame": {',
      '      "enabled": true,',
      `      "command": [${COMMAND.map(part => `"${part}"`).join(', ')}],`,
      '      "selector": "source | text.html.markdown"',
      '    }',
      '  }',
      '}',
    ].join('\n'),
    notes: ['Hovers and code lenses both show.'],
  },
  {
    id: 'jetbrains',
    editor: 'JetBrains IDEs (LSP4IJ plugin)',
    file: 'Settings → Languages & Frameworks → Language Servers → +',
    snippet: [
      'Name:     Agent blame',
      `Command:  ${COMMAND.join(' ')}`,
      'Mappings: File name patterns → *',
    ].join('\n'),
    notes: ['Needs the free LSP4IJ plugin from the Marketplace.', 'Hovers and code lenses both show.'],
  },
  {
    id: 'vscode',
    editor: 'VS Code, Cursor, Windsurf',
    file: 'a terminal',
    snippet: ['npx -y @soopster/agent-viewer lsp install code', '# or: … lsp install cursor   … lsp install windsurf'].join('\n'),
    notes: [
      'Installs the Agent blame extension with the editor\'s own command-line tool, then reload the window.',
      'Hovers and code lenses both show. Settings are under "Agent blame".',
      'Without the editor\'s CLI, `… lsp install vsix` writes the .vsix to install from the Extensions view.',
    ],
  },
]
