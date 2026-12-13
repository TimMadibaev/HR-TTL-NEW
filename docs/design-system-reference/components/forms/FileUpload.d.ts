import * as React from 'react';
export interface FileUploadProps {
  label?: React.ReactNode;
  hint?: string;
  accept?: string;
  multiple?: boolean;
  error?: React.ReactNode;
  onFiles?: (files: File[]) => void;
  title?: string;
  id?: string;
}
export function FileUpload(props: FileUploadProps): JSX.Element;
