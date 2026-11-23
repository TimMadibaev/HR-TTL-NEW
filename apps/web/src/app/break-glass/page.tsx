import type { Metadata } from 'next';
import { BreakGlassWorkspace } from '@/components/break-glass-workspace';

export const metadata:Metadata={title:'Аварийный доступ'};
export default function BreakGlassPage(){return <BreakGlassWorkspace/>;}
