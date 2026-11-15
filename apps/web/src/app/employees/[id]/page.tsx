import type { Metadata } from 'next';
import { EmployeeCard } from '@/components/employee-card';

export const metadata: Metadata = { title: 'Карточка сотрудника' };
export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmployeeCard id={id} />;
}
