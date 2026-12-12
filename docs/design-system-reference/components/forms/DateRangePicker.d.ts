export interface DateRangePickerProps { label?: string; hint?: string; error?: string; required?: boolean; id?: string;
  from?: string; to?: string; onChange?: (from: string, to: string) => void; today?: string;
  presets?: { label: string; from: string; to: string }[]; placeholder?: string; }
export function DateRangePicker(p: DateRangePickerProps): JSX.Element;
