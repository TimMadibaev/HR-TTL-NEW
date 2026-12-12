export interface OrgNode {
  id: string;
  name: string;
  type?: 'division' | 'department' | 'position';
  /** «12 сотрудников · 3 вакансии» */
  meta?: string;
  status?: 'pending' | 'draft' | 'approved';
  /** Нельзя перетаскивать */
  locked?: boolean;
  children?: OrgNode[];
}
/**
 * Дерево структуры компании.
 * @startingPoint section="Кадровые паттерны" subtitle="Дерево подразделений с действиями" viewport="700x420"
 */
export interface OrgTreeProps {
  nodes: OrgNode[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** Клавиатурная альтернатива DnD: открыть выбор нового родителя */
  onMoveRequest?: (node: OrgNode) => void;
  draggable?: boolean;
  label?: string;
  /** Подсветка допустимой цели при перетаскивании */
  dropTargetId?: string;
  /** Подсветка недопустимой цели */
  invalidTargetId?: string;
  defaultCollapsed?: string[];
}
export function OrgTree(props: OrgTreeProps): JSX.Element;
export function TreeNode(props: any): JSX.Element;
