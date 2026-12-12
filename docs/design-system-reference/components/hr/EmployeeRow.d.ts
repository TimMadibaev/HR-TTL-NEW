import * as React from 'react';
import { MenuItem } from '../overlay/DropdownMenu';
export interface EmployeeSummary { name: string; position?: string; department?: string; status?: 'active' | 'vacation' | 'dismissed'; photo?: string; href?: string; }
export interface EmployeeRowProps { employee: EmployeeSummary; onOpen?: (e: React.MouseEvent) => void; actions?: MenuItem[]; }
export function EmployeeRow(props: EmployeeRowProps): JSX.Element;
