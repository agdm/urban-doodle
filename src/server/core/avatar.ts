// The viewer's snoovatar, for their "You" marker on the crowd chart. Looked up
// from Reddit once a day per player and cached, including "has none", so a
// screen load costs one Redis read.
//
// Key: avatar:{userId}  string  the image URL, or "" for no snoovatar
import type { Viewer } from './calls.ts';
import type { Store } from './store.ts';

// Finds a user's snoovatar image URL (reddit.getSnoovatarUrl in index.ts).
export type AvatarSource = (username: string) => Promise<string | undefined>;

const KEEP_SECONDS = 24 * 60 * 60;

const avatarKey = (userId: string) => `avatar:${userId}`;

// Only an https URL is passed to the client.
const usable = (url: string | undefined): string | undefined =>
  url && url.startsWith('https://') ? url : undefined;

// The viewer's snoovatar URL, or undefined when they're logged out, have
// none, or Reddit can't be reached (not cached then, so it's tried again).
export const getAvatar = async (
  store: Store,
  source: AvatarSource | undefined,
  viewer: Viewer
): Promise<string | undefined> => {
  if (!source || !viewer.userId || !viewer.username) return undefined;
  const key = avatarKey(viewer.userId);
  const cached = await store.get(key);
  if (cached !== undefined) return usable(cached);
  let url: string | undefined;
  try {
    url = usable(await source(viewer.username));
  } catch (err) {
    console.warn('Looking up a snoovatar failed', err);
    return undefined;
  }
  await store.set(key, url ?? '', {
    expiration: new Date(Date.now() + KEEP_SECONDS * 1000),
  });
  return url;
};
