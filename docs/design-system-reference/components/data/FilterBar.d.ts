import * as React from 'react';
export interface FilterChip { label: string; onRemove?: () => void; }
export interface FilterBarProps {
  /** Поля: оберните поиск в div.ttl-filterbar__search, селекты — в div.ttl-filterbar__item */
  children: React.ReactNode;
  chips?: FilterChip[];
  onReset?: () => void;
  resultText?: string;
}
export function FilterBar(props: FilterBarProps): JSX.Element;
