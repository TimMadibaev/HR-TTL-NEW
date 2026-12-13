export interface ValidationError { id: string; label: string; message: string; }
export interface ValidationSummaryProps { errors: ValidationError[]; title?: string; }
export function ValidationSummary(props: ValidationSummaryProps): JSX.Element | null;
