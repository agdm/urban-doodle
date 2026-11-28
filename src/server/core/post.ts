import { reddit } from '@devvit/web/server';

// `gameDate` is stored on the post (postData) so the game can tell an old
// daily post from today's; see `postGameDate` in routes/api.ts.
export const createPost = async (title = 'highball-daily', gameDate?: string) =>
  await reddit.submitCustomPost({
    title,
    ...(gameDate ? { postData: { gameDate } } : {}),
  });
