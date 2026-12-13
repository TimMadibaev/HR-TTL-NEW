import * as React from 'react';
export interface BreadcrumbItem { label: React.ReactNode; href?: string; onClick?: (e: React.MouseEvent) => void; }
export function Breadcrumb(props: { items: BreadcrumbItem[] }): JSX.Element;
