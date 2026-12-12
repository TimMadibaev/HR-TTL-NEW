export interface PhoneInputProps { label?: string; hint?: string; error?: string; required?: boolean; id?: string;
  value?: string; defaultValue?: string; onChange?: (digits: string, full: string) => void; code?: string; disabled?: boolean; }
export function PhoneInput(p: PhoneInputProps): JSX.Element;
