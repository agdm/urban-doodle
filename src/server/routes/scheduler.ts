import { Hono } from 'hono';
import type { TaskRequest, TaskResponse } from '@devvit/web/server';
import { getDailyClimate } from '../core/climate';
import { runDaily } from '../core/daily';
import { createPost, pinner } from '../core/post';
import { getForecast } from '../core/weather';
import { readHometown } from '../settings';
import { gameStore, installStore } from '../stores';

// Paths match scheduler.tasks[].endpoint in devvit.json.
export const scheduler = new Hono();

scheduler.post('/daily', async (c) => {
  const task = await c.req.json<TaskRequest>();
  try {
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
    console.log(`Task ${task.name}: ${JSON.stringify(result)}`);
  } catch (error) {
    // Logged and left for the next hourly run.
    console.error(`Task ${task.name} failed: ${error}`);
  }
  return c.json<TaskResponse>({}, 200);
});
