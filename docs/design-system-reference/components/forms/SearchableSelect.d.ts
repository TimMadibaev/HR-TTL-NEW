import * as React from 'react';
export interface ComboOption {
  value: string;
  label: string;
  /** Путь в иерархии: «Департамент ИТ › Отдел сетей» */
  path?: string;
  /** Справа: «3 ед.» — связанное количество штатных единиц */
  meta?: string;
}
export interface SearchableSelectProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  id?: string;
  options: ComboOption[];
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
}
export function SearchableSelect(props: SearchableSelectProps): JSX.Element;
