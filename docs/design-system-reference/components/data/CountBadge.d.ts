export interface CountBadgeProps { count: number; variant?: 'primary' | 'neutral' | 'danger'; max?: number; /** «3 новых уведомления» */ label?: string; }
export function CountBadge(props: CountBadgeProps): JSX.Element | null;
