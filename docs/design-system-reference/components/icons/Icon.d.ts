/** Семантическая карта иконок Font Awesome 6: группа → имя → класс. */
export declare const ICONS: Record<'nav' | 'action' | 'status' | 'feedback' | 'entity' | 'ui', Record<string, string>>;
/** "action.edit" → "fa-solid fa-pen"; полный класс "fa-solid fa-pen" возвращается как есть */
export function iconClass(name: string): string;
export interface IconProps {
  /** Семантическое имя "группа.имя" (action.edit, status.pending) или класс Font Awesome */
  name: string;
  size?: number | string;
  color?: string;
  /** Доступное имя — только если иконка несёт смысл без текста рядом. Иначе скрыта от скринридера. */
  label?: string;
  fixedWidth?: boolean;
  style?: object;
}
export function Icon(props: IconProps): JSX.Element;
/** Путь иерархии «А › Б › В» с разделителем-иконкой fa-chevron-right */
export function PathText(props: { path: string; sep?: string }): JSX.Element;
