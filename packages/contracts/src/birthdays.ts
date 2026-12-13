export function birthdayInYear(monthDay: string, year: number): string {
  const adjusted = monthDay === '02-29' && !(
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  ) ? '02-28' : monthDay;
  return `${year}-${adjusted}`;
}

export function nextBirthday(monthDay: string, today: string): { nextDate: string; daysUntil: number } {
  const year = Number(today.slice(0, 4));
  let nextDate = birthdayInYear(monthDay, year);
  if (nextDate < today) nextDate = birthdayInYear(monthDay, year + 1);
  const daysUntil = (Date.parse(`${nextDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return { nextDate, daysUntil };
}
