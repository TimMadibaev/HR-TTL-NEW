export interface DatePickerProps { label?: string; hint?: string; error?: string; required?: boolean; id?: string;
  /** ISO YYYY-MM-DD */ value?: string; defaultValue?: string; onChange?: (iso: string) => void;
  min?: string; max?: string; today?: string; disabled?: boolean; placeholder?: string; }
export function DatePicker(p: DatePickerProps): JSX.Element;
export function MonthGrid(p: { year: number; month: number; value?: string; rangeFrom?: string; rangeTo?: string; min?: string; max?: string; today?: string; onPick: (iso: string) => void; onMonth: (delta: number) => void }): JSX.Element;
export function toRu(iso: string): string; export function fromRu(ru: string): string | null;
