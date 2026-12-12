import * as React from 'react';
export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  inline?: boolean;
}
export function SidePanel(props: SidePanelProps): JSX.Element | null;
