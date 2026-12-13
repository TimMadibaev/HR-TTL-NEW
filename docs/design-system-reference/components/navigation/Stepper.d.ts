export interface StepperStep { label: string; hint?: string; error?: boolean }
export function Stepper(p: { steps: StepperStep[]; current?: number; onStep?: (i: number) => void; orientation?: 'horizontal' | 'vertical' }): JSX.Element;
