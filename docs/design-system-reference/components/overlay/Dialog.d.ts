import * as React from 'react';
/**
 * Модальное окно.
 * @startingPoint section="Overlay" subtitle="Диалог с формой и действиями" viewport="700x420"
 */
export interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Описывает действие: «Новая штатная единица», «Удалить отдел?» */
  title: React.ReactNode;
  children: React.ReactNode;
  /** Кнопки: вторичная слева, основная справа */
  footer?: React.ReactNode;
  size?: 'narrow' | 'default' | 'wide';
  closeLabel?: string;
  /** Для каталога: рендер в потоке, без затемнения и ловушки фокуса */
  inline?: boolean;
}
export function Dialog(props: DialogProps): JSX.Element | null;
