export interface NotificationItem { id: string; type?: 'approval' | 'birthday' | 'import' | 'system' | 'warning' | 'document'; title: string; text?: string; time: string; read?: boolean }
export function NotificationList(p: { items: NotificationItem[]; onOpen?: (n: NotificationItem) => void; onMarkAll?: () => void; emptyText?: string }): JSX.Element;
