import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAvatar, type AvatarSource } from './avatar.ts';
import { memoryStore } from './store.ts';

const alice = { userId: 't2_alice', username: 'alice', subreddit: 'nyc' };
const URL = 'https://i.redd.it/snoovatar/avatars/alice.png';

// Counts lookups; answers from `avatars` by username.
const source = (avatars: Record<string, string | undefined>) => {
  const state = { lookups: 0, fail: false };
  const find: AvatarSource = (username) => {
    state.lookups += 1;
    return state.fail
      ? Promise.reject(new Error('Reddit down'))
      : Promise.resolve(avatars[username]);
  };
  return { find, state };
};

test('getAvatar looks a player up once and caches the URL', async () => {
  const store = memoryStore();
  const { find, state } = source({ alice: URL });
  assert.equal(await getAvatar(store, find, alice), URL);
  assert.equal(await getAvatar(store, find, alice), URL);
  assert.equal(state.lookups, 1);
});

test('getAvatar caches "has none" too', async () => {
  const store = memoryStore();
  const { find, state } = source({});
  assert.equal(await getAvatar(store, find, alice), undefined);
  assert.equal(await getAvatar(store, find, alice), undefined);
  assert.equal(state.lookups, 1);
});

test("getAvatar doesn't cache a failed lookup, so it tries again", async () => {
  const store = memoryStore();
  const { find, state } = source({ alice: URL });
  state.fail = true;
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await getAvatar(store, find, alice), undefined);
  } finally {
    console.warn = warn;
  }
  state.fail = false;
  assert.equal(await getAvatar(store, find, alice), URL);
  assert.equal(state.lookups, 2);
});

test('getAvatar skips logged-out viewers, missing sources and non-https URLs', async () => {
  const { find, state } = source({ alice: 'http://example.com/a.png' });
  assert.equal(
    await getAvatar(memoryStore(), find, { userId: null, subreddit: 'nyc' }),
    undefined
  );
  assert.equal(await getAvatar(memoryStore(), undefined, alice), undefined);
  assert.equal(await getAvatar(memoryStore(), find, alice), undefined);
  assert.equal(state.lookups, 1);
});
