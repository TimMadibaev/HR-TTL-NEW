import * as React from 'react';
import { MenuItem } from '../overlay/DropdownMenu';
export interface SplitButtonProps {
  children: React.ReactNode;
  icon?: string;
  onClick?: () => void;
  items: MenuItem[];
  menuLabel?: string;
  disabled?: boolean;
  loading?: boolean;
}
export function SplitButton(props: SplitButtonProps): JSX.Element;
