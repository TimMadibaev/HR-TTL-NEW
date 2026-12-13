export interface AccordionItem { id: string; title: string; meta?: string; icon?: string; content: React.ReactNode }
export function Accordion(p: { items: AccordionItem[]; multiple?: boolean; defaultOpen?: string[] }): JSX.Element;
