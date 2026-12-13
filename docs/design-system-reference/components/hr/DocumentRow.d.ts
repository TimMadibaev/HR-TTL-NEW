export interface DocumentRowProps {
  name: string;
  type?: 'pdf' | 'doc' | 'img';
  size?: string;
  /** ДД.ММ.ГГГГ */
  date?: string;
  status?: 'approved' | 'pending' | 'rejected' | 'sensitive';
  statusLabel?: string;
  onDownload?: () => void;
  onDelete?: () => void;
  canDelete?: boolean;
}
export function DocumentRow(props: DocumentRowProps): JSX.Element;
