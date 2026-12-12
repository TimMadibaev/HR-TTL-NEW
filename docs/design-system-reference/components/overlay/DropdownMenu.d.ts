export interface MenuItem {
  label?: string;
  /** Класс Font Awesome */
  icon?: string;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
}
export interface DropdownMenuProps {
  items: MenuItem[];
  label?: string;
  icon?: string;
  triggerVariant?: 'secondary' | 'icon';
  align?: 'left' | 'right';
  compact?: boolean;
}
export function DropdownMenu(props: DropdownMenuProps): JSX.Element;
export interface MenuListProps { items: MenuItem[]; onClose?: () => void; align?: 'left' | 'right'; label?: string; }
export function MenuList(props: MenuListProps): JSX.Element;
