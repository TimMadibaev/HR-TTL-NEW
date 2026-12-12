import * as React from 'react';
export interface FieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  /** Что произошло и как исправить */
  error?: React.ReactNode;
  required?: boolean;
  /** id контрола — связывает label, hint (id-hint) и error (id-error) */
  id?: string;
  children: React.ReactNode;
  className?: string;
}
export function Field(props: FieldProps): JSX.Element;
