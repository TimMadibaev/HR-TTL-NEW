import type { EmployeeList } from '@ttl-hr/contracts';

type EmployeeStatus = EmployeeList['items'][number]['status'];

const labels: Record<EmployeeStatus, string> = {
  incomplete: 'Требует заполнения',
  candidate: 'Оформляется',
  active: 'Действующий',
  on_leave: 'В отпуске',
  suspended: 'Приостановлен',
  terminated: 'Уволен',
};

export function EmployeeStatusBadge({ status }: { status: EmployeeStatus }) {
  return <span className={'employee-status employee-status-' + status}>{labels[status]}</span>;
}
