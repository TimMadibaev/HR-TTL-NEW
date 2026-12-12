import * as React from 'react';
/**
 * Кнопка действия. Подпись выражает результат («Сохранить», «Отправить на согласование»).
 * @startingPoint section="Действия" subtitle="Кнопки primary / secondary / danger" viewport="700x260"
 */
export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** primary — 48px, одно на контекст; secondary — 44px; tertiary/link — без фона */
  variant?: 'primary' | 'secondary' | 'tertiary' | 'danger' | 'danger-secondary' | 'link';
  /** compact — 36px, только в плотных таблицах и панелях фильтров */
  size?: 'default' | 'compact';
  /** Блокирует повторный клик и показывает спиннер */
  loading?: boolean;
  disabled?: boolean;
  /** Класс Font Awesome, напр. "fa-solid fa-plus" */
  icon?: string;
  iconRight?: string;
  block?: boolean;
  type?: 'button' | 'submit' | 'reset';
  children: React.ReactNode;
}
export function Button(props: ButtonProps): JSX.Element;
