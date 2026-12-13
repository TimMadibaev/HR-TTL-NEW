export interface BirthdayPerson { name: string; position?: string; /** ДД.ММ.ГГГГ — день, месяц и год */ birthDate: string; photo?: string; }
export interface BirthdayItemProps {
  person: BirthdayPerson;
  daysLeft?: number;
  /** Входит в ближайшие 10 — выделение */
  upcoming?: boolean;
  /** Фото только при согласии на публикацию */
  showAvatar?: boolean;
}
export function BirthdayItem(props: BirthdayItemProps): JSX.Element;
