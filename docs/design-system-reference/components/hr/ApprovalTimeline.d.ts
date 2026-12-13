import * as React from 'react';
export interface TimelineStep {
  state: 'done' | 'current' | 'rejected' | 'info' | 'pending';
  title: React.ReactNode;
  actor?: string;
  /** ДД.ММ.ГГГГ ЧЧ:ММ (Душанбе) */
  date?: string;
  note?: React.ReactNode;
  icon?: string;
}
export function ApprovalTimeline(props: { steps: TimelineStep[] }): JSX.Element;
