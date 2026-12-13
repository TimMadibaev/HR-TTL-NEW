export interface PhotoEditorProps {
  src?: string;
  name?: string;
  state?: 'default' | 'uploading' | 'error' | 'no-consent';
  progress?: number;
  /** Иконка редактирования показывается только при наличии прав */
  canEdit?: boolean;
  onEdit?: () => void;
  width?: number;
}
export function PhotoEditor(props: PhotoEditorProps): JSX.Element;
