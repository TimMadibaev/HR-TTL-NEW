import * as React from 'react';
import { EmployeeSummary } from './EmployeeRow';
export interface EmployeeCardProps { employee: EmployeeSummary; onOpen?: (e: React.MouseEvent) => void; }
export function EmployeeCard(props: EmployeeCardProps): JSX.Element;
