import type { Metadata } from 'next';
import { UserAccessWorkspace } from '@/components/user-access-workspace';

export const metadata: Metadata = { title: 'Пользователи и доступ' };

export default function UsersPage() {
  return <UserAccessWorkspace />;
}
