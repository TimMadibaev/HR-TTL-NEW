import * as React from 'react';
export interface BackLinkProps { href?: string; children?: React.ReactNode; onClick?: (e: React.MouseEvent) => void; }
export function BackLink(props: BackLinkProps): JSX.Element;
