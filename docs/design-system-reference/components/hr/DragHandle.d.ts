import * as React from 'react';
export interface DragHandleProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** «Переместить отдел «Логистика»» */
  label?: string;
  /** Режим перемещения с клавиатуры */
  active?: boolean;
  onToggle?: (active: boolean) => void;
  onKeyMove?: (delta: -1 | 1) => void;
}
export function DragHandle(props: DragHandleProps): JSX.Element;
