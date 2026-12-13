import type { HrReferenceCategory, HrReferenceEntry } from '@ttl-hr/contracts';

const alphabetical = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

export type HrReferenceRow = {
  id: string;
  nameRu: string;
  nameTg: string | null;
  translationConflict: boolean;
  usageCount: number;
  entries: HrReferenceEntry[];
};

export function referenceRows(category: HrReferenceCategory, entries: HrReferenceEntry[]): HrReferenceRow[] {
  const groups = new Map<string, HrReferenceEntry[]>();
  for (const entry of entries) {
    const key = category === 'position'
      ? entry.nameRu.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru')
      : entry.id;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups].map(([key, group]) => {
    const members = [...group].sort((a, b) => alphabetical.compare(a.parentName ?? '', b.parentName ?? '') || a.id.localeCompare(b.id));
    const translations = [...new Set(members.map((entry) => entry.nameTg?.trim()).filter((value): value is string => Boolean(value)))];
    return {
      id: category === 'position' ? `position:${key}` : members[0]!.id,
      nameRu: members[0]!.nameRu,
      nameTg: translations.length === 1 ? translations[0]! : null,
      translationConflict: translations.length > 1 || (translations.length === 1 && members.some((entry) => !entry.nameTg?.trim())),
      usageCount: members.reduce((sum, entry) => sum + entry.usageCount, 0),
      entries: members,
    };
  }).sort((a, b) => alphabetical.compare(a.nameRu, b.nameRu) || a.id.localeCompare(b.id));
}
