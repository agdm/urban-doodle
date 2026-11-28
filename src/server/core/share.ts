// Sharing a call as a comment on the post. The comment is the player's own
// message plus one line built from their stored call, so the call it names is
// always the real one.
//
// Key: shares:{date}:{userId}  hash  questionId -> comment id (one share per call)
import { sideLabel } from '../../shared/scoring.ts';
import type { Call, Question } from '../../shared/types.ts';
import type { Store } from './store.ts';

const KEEP_SECONDS = 30 * 24 * 60 * 60;

const sharesKey = (date: string, userId: string) => `shares:${date}:${userId}`;

// Posts `text` as a comment on post `postId`, as the viewer.
export type CommentPoster = (
  postId: string,
  text: string
) => Promise<{ id: string }>;

export const shareText = (message: string, question: Question, call: Call) =>
  `${message.trim()}\n\n^(My Highball call: ${question.headline} ${sideLabel(
    question.kind,
    call.side
  )} at ${call.price})`;

// Question ids the player has shared today (not ones still being posted).
export const getSharedQuestionIds = async (
  store: Store,
  date: string,
  userId: string
): Promise<string[]> =>
  Object.entries(await store.hGetAll(sharesKey(date, userId)))
    .filter(([, commentId]) => commentId !== 'pending')
    .map(([questionId]) => questionId);

export const getShare = (
  store: Store,
  date: string,
  userId: string,
  questionId: string
): Promise<string | undefined> =>
  store.hGet(sharesKey(date, userId), questionId);

// Claims the one share for this call; false when it was already shared (or is
// being shared by another request).
export const claimShare = async (
  store: Store,
  date: string,
  userId: string,
  questionId: string
): Promise<boolean> => {
  const claimed = await store.hSetNX(
    sharesKey(date, userId),
    questionId,
    'pending'
  );
  if (claimed) await store.expire(sharesKey(date, userId), KEEP_SECONDS);
  return claimed === 1;
};

export const recordShare = (
  store: Store,
  date: string,
  userId: string,
  questionId: string,
  commentId: string
) => store.hSet(sharesKey(date, userId), { [questionId]: commentId });

// Lets the player try again after a failed post.
export const releaseShare = (
  store: Store,
  date: string,
  userId: string,
  questionId: string
) => store.hDel(sharesKey(date, userId), [questionId]);
