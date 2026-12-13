import * as React from 'react';
export interface MobileDrawerProps { open: boolean; onClose: () => void; children: React.ReactNode; label?: string; }
export function MobileDrawer(props: MobileDrawerProps): JSX.Element | null;
