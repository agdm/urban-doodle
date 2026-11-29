import { Hono } from 'hono';
import type { OnAppInstallRequest, TriggerResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { getDailyClimate } from '../core/climate';
import { runDaily } from '../core/daily';
import { createPost, pinner } from '../core/post';
import { getForecast } from '../core/weather';
import { readHometown } from '../settings';
import { gameStore, installStore } from '../stores';

export const triggers = new Hono();

// Runs the daily job right away, so a new install gets today's post now rather
// than at the next hourly run, and that run sees the post and skips it.
triggers.post('/on-app-install', async (c) => {
  try {
    const input = await c.req.json<OnAppInstallRequest>();
    const result = await runDaily({
      store: gameStore,
      installStore,
      forecast: getForecast,
      climate: getDailyClimate,
      createPost,
      pinner,
      hometownSetting: readHometown,
      now: new Date(),
    });

    return c.json<TriggerResponse>(
      {
        status: 'success',
        message: `Post ${result.postId} ready in subreddit ${context.subredditName} for ${result.date} (trigger: ${input.type})`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>(
      {
        status: 'error',
        message: 'Failed to create post',
      },
      400
    );
  }
});
