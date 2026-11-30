/** A YAML list of names, or one comma-separated string of them. */
export function nameList(value: unknown): string[] {
  const names = typeof value === 'string' ? value.split(',') : value;
  if (!Array.isArray(names)) return [];
  return [
    ...new Set(
      names.flatMap((name) =>
        typeof name === 'string' && name.trim() ? [name.trim()] : [],
      ),
    ),
  ];
}
