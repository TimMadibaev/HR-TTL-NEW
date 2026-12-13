import * as React from 'react';
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: React.ReactNode;
  hint?: string;
  error?: React.ReactNode;
  required?: boolean;
  maxLength?: number;
}
export function Textarea(props: TextareaProps): JSX.Element;
