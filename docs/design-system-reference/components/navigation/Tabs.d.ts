export interface TabItem { id: string; label: string; icon?: string; count?: number; }
export interface TabsProps {
  tabs: TabItem[];
  value: string;
  onChange?: (id: string) => void;
  variant?: 'underline' | 'pill';
  label?: string;
}
export function Tabs(props: TabsProps): JSX.Element;
