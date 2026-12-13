export interface CalendarDayProps { day: number; outside?: boolean; today?: boolean; count?: number; selected?: boolean; onClick?: () => void; }
export function CalendarDay(props: CalendarDayProps): JSX.Element;
export interface BirthdayCalendarProps {
  year: number;
  /** 0–11 */
  month: number;
  /** { день: количество дней рождения } */
  counts?: Record<number, number>;
  selected?: number | null;
  onSelect?: (day: number | null) => void;
  /** День месяца «сегодня», если месяц текущий */
  today?: number;
  onPrev?: () => void;
  onNext?: () => void;
}
export function BirthdayCalendar(props: BirthdayCalendarProps): JSX.Element;
