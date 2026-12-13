import * as React from 'react';
export interface TopbarUser { name: string; role: string; initials: string; }
export interface TopbarProps {
  onMenu?: () => void;
  /** Показывать кнопку меню — на ширине ≤ 1199 px */
  showMenu?: boolean;
  user?: TopbarUser;
  notifications?: number;
  onNotifications?: () => void;
  /** Слот: глобальный поиск или контекст */
  children?: React.ReactNode;
}
export function Topbar(props: TopbarProps): JSX.Element;
