import type { Metadata } from 'next';
import { EmployeeDirectory } from '@/components/employee-directory';

export const metadata: Metadata = { title: 'Сотрудники' };
export default function EmployeesPage() { return <EmployeeDirectory />; }
