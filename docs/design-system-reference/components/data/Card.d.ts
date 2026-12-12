import * as React from 'react';
export interface CardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  /** Без внутренних полей — для таблиц и списков */
  flush?: boolean;
  /** Кликабельная карточка: рамка primary-border на hover. Статичная карточка не имеет hover. */
  interactive?: boolean;
  as?: 'section' | 'article' | 'div';
  onClick?: () => void;
  className?: string;
}
export function Card(props: CardProps): JSX.Element;
