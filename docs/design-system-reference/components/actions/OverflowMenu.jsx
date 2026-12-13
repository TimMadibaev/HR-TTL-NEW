import React from 'react';
import { DropdownMenu } from '../overlay/DropdownMenu.jsx';

export function OverflowMenu({ items = [], label = 'Действия', compact = true, align = 'right' }) {
  return <DropdownMenu items={items} label={label} triggerVariant="icon" icon="fa-solid fa-ellipsis" compact={compact} align={align} />;
}
