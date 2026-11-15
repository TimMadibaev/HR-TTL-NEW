import type { Metadata } from 'next';
import { HireDraftForm } from '@/components/hire-draft-form';

export const metadata: Metadata = { title: 'Проект приёма' };
export default function NewEmployeePage() { return <HireDraftForm />; }
