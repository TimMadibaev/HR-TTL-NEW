import * as React from 'react';
export interface VacancyItemProps { position: string; department: string; count?: number; /** ДД.ММ.ГГГГ */ since?: string; overdue?: boolean; onOpen?: (e: React.MouseEvent) => void; }
export function VacancyItem(props: VacancyItemProps): JSX.Element;
