import * as React from 'react';
export interface PopoverProps {
  label: string;
  icon?: string;
  title?: string;
  children: React.ReactNode;
  triggerVariant?: 'secondary' | 'icon';
}
export function Popover(props: PopoverProps): JSX.Element;
