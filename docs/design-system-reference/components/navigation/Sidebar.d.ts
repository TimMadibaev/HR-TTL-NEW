import * as React from 'react';
export interface NavItem { label: string; href: string; icon?: string; count?: number; }
export interface NavGroup { title?: string; /** Приглушённая административная группа */ admin?: boolean; items: NavItem[]; }
/**
 * Боковая навигация рабочего пространства.
 * @startingPoint section="Навигация" subtitle="Sidebar 240 px с группами" viewport="700x560"
 */
export interface SidebarProps {
  brand?: React.ReactNode;
  groups: NavGroup[];
  /** Текущий маршрут, напр. "/employees" */
  current?: string;
  onNavigate?: (href: string) => void;
  label?: string;
}
export function Sidebar(props: SidebarProps): JSX.Element;
