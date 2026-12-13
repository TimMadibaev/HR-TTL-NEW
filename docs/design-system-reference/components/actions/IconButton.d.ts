import * as React from 'react';
export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Класс Font Awesome */
  icon: string;
  /** Доступное имя и всплывающая подсказка. Обязательно. */
  label: string;
  variant?: 'default' | 'ghost' | 'primary' | 'danger';
  size?: 'default' | 'compact';
  /** Красная точка — есть непрочитанное */
  dot?: boolean;
}
export function IconButton(props: IconButtonProps): JSX.Element;
