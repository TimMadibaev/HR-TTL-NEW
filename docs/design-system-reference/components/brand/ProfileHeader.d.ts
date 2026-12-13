import * as React from 'react';
export interface ProfileEmployee { name: string; position?: string; department?: string; status?: 'active' | 'vacation' | 'dismissed'; photo?: string; /** Есть изменения, ожидающие решения директора */ pending?: boolean; }
export interface ProfileHeaderProps {
  employee: ProfileEmployee;
  canEdit?: boolean;
  actions?: React.ReactNode;
  photoState?: 'default' | 'uploading' | 'error' | 'no-consent';
  onEditPhoto?: () => void;
}
export function ProfileHeader(props: ProfileHeaderProps): JSX.Element;
