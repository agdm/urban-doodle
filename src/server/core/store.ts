// The part of the Redis client the game uses. Devvit's `redis` and
// `redis.global` both fit this type, and tests pass memoryStore() instead, so
// routes never import Devvit.
export type Store = {
  get(key: string): Promise<string | undefined>;
  // With nx, sets the key only if it doesn't exist yet.
  set(
    key: string,
    value: string,
    options?: { nx?: boolean; expiration?: Date }
  ): Promise<string>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  // Sets the field only if it isn't there yet; resolves 1 if it was set, 0 if not.
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  hLen(key: string): Promise<number>;
  hDel(key: string, fields: string[]): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  // Sorted sets, for the season leaderboard. zRank counts from the lowest score.
  zAdd(
    key: string,
    ...members: { member: string; score: number }[]
  ): Promise<number>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  // Members by rank, from `start` to `stop` inclusive; reverse puts the
  // highest score first.
  zRange(
    key: string,
    start: number,
    stop: number,
    options: { by: 'rank'; reverse?: boolean }
  ): Promise<{ member: string; score: number }[]>;
};

// An in-memory Store for tests. Expiry is ignored.
export const memoryStore = (): Store => {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const zsets = new Map<string, Map<string, number>>();
  const zset = (key: string): Map<string, number> => {
    const existing = zsets.get(key);
    if (existing) return existing;
    const created = new Map<string, number>();
    zsets.set(key, created);
    return created;
  };
  const hash = (key: string): Map<string, string> => {
    const existing = hashes.get(key);
    if (existing) return existing;
    const created = new Map<string, string>();
    hashes.set(key, created);
    return created;
  };
  return {
    get: (key) => Promise.resolve(strings.get(key)),
    set: (key, value, options) => {
      if (!(options?.nx && strings.has(key))) strings.set(key, value);
      return Promise.resolve('OK');
    },
    hGet: (key, field) => Promise.resolve(hashes.get(key)?.get(field)),
    hGetAll: (key) =>
      Promise.resolve(Object.fromEntries(hashes.get(key) ?? new Map())),
    hSet: (key, fieldValues) => {
      const h = hash(key);
      const added = Object.keys(fieldValues).filter((f) => !h.has(f)).length;
      for (const [field, value] of Object.entries(fieldValues))
        h.set(field, value);
      return Promise.resolve(added);
    },
    hSetNX: (key, field, value) => {
      const h = hash(key);
      if (h.has(field)) return Promise.resolve(0);
      h.set(field, value);
      return Promise.resolve(1);
    },
    hIncrBy: (key, field, value) => {
      const h = hash(key);
      const next = Number(h.get(field) ?? 0) + value;
      h.set(field, String(next));
      return Promise.resolve(next);
    },
    hLen: (key) => Promise.resolve(hashes.get(key)?.size ?? 0),
    hDel: (key, fields) => {
      const h = hashes.get(key);
      return Promise.resolve(fields.filter((f) => h?.delete(f)).length);
    },
    expire: () => Promise.resolve(),
    zAdd: (key, ...members) => {
      const z = zset(key);
      const added = members.filter((m) => !z.has(m.member)).length;
      for (const { member, score } of members) z.set(member, score);
      return Promise.resolve(added);
    },
    // Redis orders equal scores by member, so this does too.
    zRank: (key, member) => {
      const z = zsets.get(key);
      if (!z?.has(member)) return Promise.resolve(undefined);
      const order = [...z.entries()]
        .sort(([a, x], [b, y]) => x - y || (a < b ? -1 : a > b ? 1 : 0))
        .map(([m]) => m);
      return Promise.resolve(order.indexOf(member));
    },
    zCard: (key) => Promise.resolve(zsets.get(key)?.size ?? 0),
    zRange: (key, start, stop, options) => {
      const sorted = [...(zsets.get(key) ?? new Map<string, number>())]
        .map(([member, score]) => ({ member, score }))
        .sort(
          (a, b) =>
            a.score - b.score ||
            (a.member < b.member ? -1 : a.member > b.member ? 1 : 0)
        );
      if (options.reverse) sorted.reverse();
      return Promise.resolve(sorted.slice(start, stop + 1));
    },
  };
};
