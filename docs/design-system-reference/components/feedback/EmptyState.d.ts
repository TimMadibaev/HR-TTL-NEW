import * as React from 'react';
export interface EmptyStateProps {
  variant?: 'empty' | 'search' | 'error' | 'forbidden' | 'notfound' | 'offline';
  icon?: string;
  title?: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}
export function EmptyState(props: EmptyStateProps): JSX.Element;
