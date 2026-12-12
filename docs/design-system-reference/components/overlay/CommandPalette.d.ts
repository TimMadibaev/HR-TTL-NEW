export interface CommandItem { id: string; group: string; label: string; meta?: string; icon?: string }
export function CommandPalette(p: { open: boolean; onClose?: () => void; items: CommandItem[]; onSelect?: (i: CommandItem) => void; placeholder?: string; inline?: boolean }): JSX.Element | null;
