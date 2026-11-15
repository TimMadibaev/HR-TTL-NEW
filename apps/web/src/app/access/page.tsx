import type { Metadata } from 'next';
import { AccessWorkspace } from '@/components/access-workspace';

export const metadata: Metadata = { title: 'Права доступа' };
export default function AccessPage() { return <AccessWorkspace />; }
