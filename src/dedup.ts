export function canonical(text: string): string {
  return text.normalize("NFKC").trim()
    .replace(/[\p{P}\p{S}\s]+/gu, "")
    .replace(/偶遇(?:了)?(?:同城的)?/g, "偶遇");
}

export function foldRelations<T extends {
  category: string;
  summary: string;
  date: string;
  poi_id?: string;
  occurrences?: number;
}>(items: T[], allDays = false): T[] {
  const result: T[] = [];
  const positions = new Map<string, number>();

  for (const item of items) {
    if (item.category !== "relation") {
      result.push({ ...item });
      continue;
    }

    const key = JSON.stringify([
      allDays ? null : item.date,
      canonical(item.summary),
      item.poi_id ?? null,
    ]);
    const position = positions.get(key);

    if (position === undefined) {
      positions.set(key, result.length);
      result.push({ ...item });
    } else {
      const previous = result[position];
      result[position] = {
        ...previous,
        occurrences: (previous.occurrences ?? 1) + (item.occurrences ?? 1),
      };
    }
  }

  return result;
}

export function dayKey(seconds: number): string {
  const date = new Date(seconds * 1000);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}