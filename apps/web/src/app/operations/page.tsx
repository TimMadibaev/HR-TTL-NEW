import type { Metadata } from 'next';
import { OperationsWorkspace } from '@/components/operations-workspace';

export const metadata:Metadata={title:'Контроль системы'};
export default function OperationsPage(){return <OperationsWorkspace/>;}
