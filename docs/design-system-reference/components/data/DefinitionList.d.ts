import * as React from 'react';
export interface DefinitionItem { term: React.ReactNode; desc?: React.ReactNode; }
export function DefinitionList(props: { items: DefinitionItem[] }): JSX.Element;
