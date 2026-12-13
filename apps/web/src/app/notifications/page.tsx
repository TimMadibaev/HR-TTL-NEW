import type { Metadata } from 'next';
import { NotificationsWorkspace } from '@/components/notifications-workspace';

export const metadata:Metadata={title:'Уведомления'};
export default function NotificationsPage(){return <NotificationsWorkspace/>;}
