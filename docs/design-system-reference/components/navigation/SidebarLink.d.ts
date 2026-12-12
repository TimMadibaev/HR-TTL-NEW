import * as React from 'react';
export interface SidebarLinkProps {
  icon?: string;
  label: React.ReactNode;
  href?: string;
  active?: boolean;
  count?: number;
  onClick?: (e: React.MouseEvent) => void;
}
export function SidebarLink(props: SidebarLinkProps): JSX.Element;
