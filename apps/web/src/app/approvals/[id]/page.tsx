import type { Metadata } from 'next';
import { ApprovalDetail } from '@/components/approval-detail';

export const metadata: Metadata = { title: 'Проект кадрового изменения' };
export default async function ApprovalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ApprovalDetail id={id} />;
}
