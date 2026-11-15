import type { Metadata } from 'next';
import { StructureWorkspace } from '@/components/structure-workspace';

export const metadata: Metadata = { title: 'Структура компании' };

export default function StructurePage() {
  return <StructureWorkspace />;
}
