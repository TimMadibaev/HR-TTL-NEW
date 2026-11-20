import type { Metadata } from 'next';
import { ReportsWorkspace } from '@/components/reports-workspace';

export const metadata:Metadata={title:'Отчёты и экспорт'};
export default function ReportsPage(){return <ReportsWorkspace/>;}
