import type { Metadata } from 'next';
import { PrintJobsWorkspace } from '@/components/print-jobs-workspace';

export const metadata:Metadata={title:'Печать удостоверений'};
export default function PrintJobsPage(){return <PrintJobsWorkspace />;}
