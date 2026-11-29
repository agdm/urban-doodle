import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import {
  context,
  createServer,
  getServerPort,
  reddit,
} from '@devvit/web/server';
import { getForecast } from './core/weather';
import { readHometown } from './settings';
import { gameStore, installStore } from './stores';
import { createApi } from './routes/api';
import { forms } from './routes/forms';
import { menu } from './routes/menu';
import { scheduler } from './routes/scheduler';
import { triggers } from './routes/triggers';

const isPostId = (id: string): id is `t3_${string}` => id.startsWith('t3_');

const app = new Hono();
const internal = new Hono();

internal.route('/menu', menu);
internal.route('/form', forms);
internal.route('/triggers', triggers);
internal.route('/scheduler', scheduler);

app.route(
  '/api',
  createApi({
    // See stores.ts for which data goes where.
    store: gameStore,
    installStore,
    forecast: getForecast,
    // Devvit sets context per request.
    viewer: () => ({
      userId: context.userId ?? null,
      ...(context.username ? { username: context.username } : {}),
      subreddit: context.subredditName ?? 'unknown',
    }),
    now: () => new Date(),
    postId: () => context.postId ?? null,
    // Posts as the player (permissions.reddit.scope "user" in devvit.json).
    submitComment: async (postId, text) => {
      if (!isPostId(postId)) throw new Error(`Not a post id: ${postId}`);
      const comment = await reddit.submitComment({
        id: postId,
        text,
        runAs: 'USER',
      });
      return { id: comment.id };
    },
    hometownSetting: readHometown,
    avatar: (username) => reddit.getSnoovatarUrl(username),
    postGameDate: () => {
      const gameDate: unknown = context.postData?.gameDate;
      return typeof gameDate === 'string' ? gameDate : null;
    },
  })
);
app.route('/internal', internal);

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
