import type { Metadata } from 'next';
import { LegacyImportWorkspace } from '@/components/legacy-import-workspace';

export const metadata: Metadata = { title: 'Импорт кадровых данных' };

export default function ImportsPage() {
  return <LegacyImportWorkspace />;
}
