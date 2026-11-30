/** A page's `searchParams` as a URLSearchParams, keeping a key that repeats once per value and an empty value as written. */
export function searchParamsOf(
  record: Record<string, string | string[] | undefined>,
) {
  return new URLSearchParams(
    Object.entries(record).flatMap(([key, value]) =>
      [value].flat().flatMap((one) => (one === undefined ? [] : [[key, one]])),
    ),
  );
}
