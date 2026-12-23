export interface SortableGroupItem {
  id: string;
  name: string;
  sort_order?: number;
}

export function sortOrderedGroups<T extends SortableGroupItem>(items: T[]): T[] {
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const oa =
        typeof a.item.sort_order === 'number' && Number.isFinite(a.item.sort_order)
          ? a.item.sort_order
          : Number.MAX_SAFE_INTEGER;
      const ob =
        typeof b.item.sort_order === 'number' && Number.isFinite(b.item.sort_order)
          ? b.item.sort_order
          : Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return a.idx - b.idx;
    })
    .map(({ item }) => item);
}

export function moveOrderedGroup<T extends SortableGroupItem>(
  items: T[],
  targetId: string,
  direction: 'up' | 'down'
): T[] | null {
  const ordered = sortOrderedGroups(items);
  const currentIdx = ordered.findIndex((g) => g.id === targetId);
  if (currentIdx === -1) return null;
  const targetIdx = direction === 'up' ? currentIdx - 1 : currentIdx + 1;
  if (targetIdx < 0 || targetIdx >= ordered.length) return null;

  const nextOrdered = [...ordered];
  const [moved] = nextOrdered.splice(currentIdx, 1);
  nextOrdered.splice(targetIdx, 0, moved);

  return nextOrdered.map((g, idx) => ({
    ...g,
    sort_order: idx + 1,
  }));
}

export function getNextGroupSortOrder<T extends { sort_order?: number }>(items: T[]): number {
  const maxOrder = items.reduce(
    (max, item, idx) =>
      Math.max(
        max,
        typeof item.sort_order === 'number' && Number.isFinite(item.sort_order)
          ? item.sort_order
          : idx + 1
      ),
    0
  );
  return maxOrder + 1;
}
