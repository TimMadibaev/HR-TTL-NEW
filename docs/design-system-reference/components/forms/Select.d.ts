import * as React from 'react';
export interface SelectOption { value: string; label: string; disabled?: boolean; }
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  /** Реальные опции справочника. Пустой список — показывайте причину, а не фиктивный пункт. */
  options: Array<SelectOption | string>;
  placeholder?: string;
}
export function Select(props: SelectProps): JSX.Element;
