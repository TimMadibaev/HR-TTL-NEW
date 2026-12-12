import * as React from 'react';
export interface SortableHeaderProps { label: React.ReactNode; active?: boolean; direction?: 'asc' | 'desc'; onClick?: () => void; }
export function SortableHeader(props: SortableHeaderProps): JSX.Element;
