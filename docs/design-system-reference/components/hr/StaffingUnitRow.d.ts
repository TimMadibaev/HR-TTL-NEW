export interface StaffingUnit { code: string; department: string; path?: string; position: string; rates: number; occupied: number; vacant: number; }
export interface StaffingUnitRowProps { unit: StaffingUnit; onEdit?: () => void; }
/** Рендерит <tr> — используйте внутри table.ttl-table с колонками: Код, Подразделение, Должность, Ставок, Занято, Вакантно, действия */
export function StaffingUnitRow(props: StaffingUnitRowProps): JSX.Element;
