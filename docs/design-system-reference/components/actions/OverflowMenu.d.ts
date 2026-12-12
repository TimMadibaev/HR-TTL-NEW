import { MenuItem } from '../overlay/DropdownMenu';
export interface OverflowMenuProps {
  items: MenuItem[];
  /** Доступное имя триггера, напр. «Действия: Каримова Н.» */
  label?: string;
  compact?: boolean;
  align?: 'left' | 'right';
}
export function OverflowMenu(props: OverflowMenuProps): JSX.Element;
