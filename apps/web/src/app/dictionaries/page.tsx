import type { Metadata } from 'next';
import { HrDictionariesWorkspace } from '@/components/hr-dictionaries-workspace';
export const metadata:Metadata={title:'Справочники HR'};
export default function DictionariesPage(){return <HrDictionariesWorkspace/>;}
