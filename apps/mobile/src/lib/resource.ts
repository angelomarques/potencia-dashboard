const cache = new Map<string, Promise<unknown>>();

export function resource<T>(
  key: string,
  generation: number,
  factory: () => Promise<T>,
): Promise<T> {
  const cacheKey = `${key}#${generation}`;
  const existing = cache.get(cacheKey);
  if (existing) {
    return existing as Promise<T>;
  }
  const created = factory();
  cache.set(cacheKey, created);
  return created;
}
