import * as React from 'react';
export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Одно primary + при необходимости secondary */
  actions?: React.ReactNode;
  /** Breadcrumb или BackLink */
  above?: React.ReactNode;
}
export function PageHeader(props: PageHeaderProps): JSX.Element;
