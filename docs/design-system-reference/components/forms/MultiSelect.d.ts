import * as React from 'react';
import { ComboOption } from './SearchableSelect';
export interface MultiSelectProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  id?: string;
  options: ComboOption[];
  value: string[];
  onChange?: (value: string[]) => void;
  placeholder?: string;
  emptyText?: string;
}
export function MultiSelect(props: MultiSelectProps): JSX.Element;
