import { settings } from '@devvit/web/server';
import type { HometownSetting } from './core/hometown.ts';

// The subreddit's `hometown` setting (devvit.json): a city id or "none". A
// select can come back as a one-item array, so this takes the first item.
export const readHometown: HometownSetting = async () => {
  const value = await settings.get('hometown');
  const first: unknown = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first : undefined;
};
