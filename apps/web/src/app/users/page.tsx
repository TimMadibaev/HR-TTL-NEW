import type { Metadata } from 'next';
import { UserManagementWorkspace } from '@/components/user-management-workspace';

export const metadata: Metadata = { title: 'Пользователи системы' };

export default function UsersPage() {
  return <UserManagementWorkspace />;
}
