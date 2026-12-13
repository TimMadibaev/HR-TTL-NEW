import * as React from 'react';
export interface MetricCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: string;
  meta?: React.ReactNode;
  metaIcon?: string;
  href?: string;
  onClick?: (e: React.MouseEvent) => void;
}
export function MetricCard(props: MetricCardProps): JSX.Element;
