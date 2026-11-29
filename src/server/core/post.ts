import { reddit } from '@devvit/web/server';
import type { PostPinner } from './daily.ts';

const isPostId = (id: string): id is `t3_${string}` => id.startsWith('t3_');

const getPost = async (id: string) => {
  if (!isPostId(id)) throw new Error(`Not a post id: ${id}`);
  return await reddit.getPostById(id);
};

// `gameDate` is stored on the post (postData) so the game can tell an old
// daily post from today's; see `postGameDate` in routes/api.ts.
export const createPost = async (title = 'highball-daily', gameDate?: string) =>
  await reddit.submitCustomPost({
    title,
    ...(gameDate ? { postData: { gameDate } } : {}),
  });

// The daily job's pins. sticky() with no slot takes the bottom-most free one,
// so a mod's own pin in the top slot stays put.
export const pinner: PostPinner = {
  pin: async (id) => (await getPost(id)).sticky(),
  unpin: async (id) => (await getPost(id)).unsticky(),
};
