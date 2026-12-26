export const views = {
  preview: () => ({
    title: 'Compact Memory Transcript',
    blocks: [
      { type: 'text', text: 'When a turn includes remembered context, the transcript shows its first entry under a short label.' },
      { type: 'heading', text: 'Example' },
      { type: 'item', label: 'Project memory', detail: 'Run the focused smoke test after changing a plugin.' },
      { type: 'item', label: 'Learned corrections', detail: 'Check the interface in more than one state before reporting on it.' },
      { type: 'text', tone: 'muted', text: 'Open Shared Project Memory or Correction Memory from the palette to browse the saved entries.' },
    ],
  }),
}
