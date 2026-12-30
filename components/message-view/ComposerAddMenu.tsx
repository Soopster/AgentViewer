'use client'
import { useState } from 'react'
import { Paperclip, Plug, Users } from 'lucide-react'
import { dispatchPluginCommand } from '@/lib/plugins/commandBus'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { WEB_COMPOSER_PLUGIN_COMMANDS } from './lazyPanels'

// Everything that adds to a message or the conversation, under one button and
// named in words.
export function ComposerAddMenu({
  compact,
  attachmentPanelOpen,
  onToggleAttachments,
  commands,
  onAddTeammates,
}: {
  compact?: boolean
  attachmentPanelOpen: boolean
  onToggleAttachments: () => void
  commands: typeof WEB_COMPOSER_PLUGIN_COMMANDS
  /** Absent once the conversation has a team: its tab is the way in then. */
  onAddTeammates?: () => void
}) {
  const [open, setOpen] = useState(false)
  const run = (action: () => void) => () => {
    setOpen(false)
    action()
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="brumby-web-composer-add brumby-hover-control" aria-label="Add to message" title="Add attachments and tools">
          {compact ? <Paperclip size={16} /> : '＋'}
        </button>
      </PopoverTrigger>
      {/* The chosen action places focus itself; returning it to ＋ would take it back. */}
      <PopoverContent align="start" side="top" className="brumby-web-composer-add-menu w-56 p-1" onCloseAutoFocus={(event) => event.preventDefault()}>
        <button type="button" className="brumby-hover-fill" aria-expanded={attachmentPanelOpen} onClick={run(onToggleAttachments)}>
          <span>
            <Paperclip size={14} />
          </span>
          <span>{attachmentPanelOpen ? 'Hide attachments' : 'Add attachment'}</span>
        </button>
        {commands.map((command) => (
          <button
            type="button"
            key={command.id}
            className="brumby-hover-fill"
            data-plugin-command={command.id}
            title={command.label}
            onClick={run(() => dispatchPluginCommand(command.id))}
          >
            <span>{command.webComposerGlyph ?? <Plug size={14} />}</span>
            <span>{command.webComposerLabel}</span>
          </button>
        ))}
        {onAddTeammates && (
          <button type="button" className="brumby-hover-fill" onClick={run(onAddTeammates)}>
            <span>
              <Users size={14} />
            </span>
            <span>Add teammates</span>
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}
