// The one place the app picks its Redis keyspaces. Everything else takes a
// Store, so switching to global Redis is the one line marked below.
//
// gameStore: the data every subreddit should share. Questions, calls, crowds,
//   trends, settlements, players, days played, points and the season boards
//   (core/calls.ts, questions.ts, settle.ts, season.ts). It belongs in
//   redis.global: one game, one call per player, a real All Reddit crowd. Devvit
//   rejects global Redis for this app until Reddit enables it ("global redis is
//   not supported on this app"), so for now each subreddit keeps its own.
// installStore: data that always stays per subreddit. Just each day's post id
//   (post:{date} in core/daily.ts), since every subreddit has its own post.
//
// Switching to global: each subreddit's hourly job will also settle and score
// the shared days. That's safe (both skip finished work) but repeats it. Data
// saved per subreddit before the switch doesn't move; start fresh.
import { redis } from '@devvit/web/server';
import type { Store } from './core/store';

// Change to redis.global once Reddit enables it for the app.
export const gameStore: Store = redis;

export const installStore: Store = redis;
