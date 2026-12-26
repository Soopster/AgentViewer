import { ChevronDown, ChevronRight, Folder, FolderOpen } from 'lucide-react'

export function ExplorerChevron({ collapsed }: { collapsed: boolean }) {
  const Icon = collapsed ? ChevronRight : ChevronDown
  return <Icon size={14} aria-hidden="true" className="shrink-0 text-[var(--text-3)]" />
}

export function ExplorerFolderIcon({ collapsed }: { collapsed: boolean }) {
  const Icon = collapsed ? Folder : FolderOpen
  return <Icon size={14} aria-hidden="true" className="shrink-0 text-[var(--amber)]" />
}
