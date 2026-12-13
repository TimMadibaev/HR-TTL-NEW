import type { Metadata } from 'next';
import { BirthdayWorkspace } from '@/components/birthday-workspace';

export const metadata:Metadata={title:'Дни рождения сотрудников'};
export default function BirthdaysPage(){return <BirthdayWorkspace/>;}
