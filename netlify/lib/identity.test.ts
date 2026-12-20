// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readNetlifyIdentity } from './identity';

const USER_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('readNetlifyIdentity', () => {
  it('normalizes a valid Netlify Identity user with name, email, and picture', async () => {
    const account = await readNetlifyIdentity(() => Promise.resolve({
      id: USER_ID,
      name: '  Chris Odegard  ',
      email: 'chris@example.com',
      pictureUrl: 'https://example.com/avatar.png',
    }));

    expect(account).toEqual({
      id: USER_ID,
      name: 'Chris Odegard',
      email: 'chris@example.com',
      picture: 'https://example.com/avatar.png',
    });
  });

  it('falls back to the email local part or a default name when name is absent', async () => {
    expect(await readNetlifyIdentity(() => Promise.resolve({
      id: USER_ID,
      email: 'chris@example.com',
    }))).toEqual({
      id: USER_ID,
      name: 'chris',
      email: 'chris@example.com',
    });

    expect(await readNetlifyIdentity(() => Promise.resolve({
      id: USER_ID,
    }))).toEqual({
      id: USER_ID,
      name: 'Netlify Player',
    });
  });

  it('drops non-https or oversized picture URLs and oversized emails', async () => {
    expect(await readNetlifyIdentity(() => Promise.resolve({
      id: USER_ID,
      name: 'Chris',
      email: `${'a'.repeat(120)}@example.com`,
      pictureUrl: 'http://insecure.example.com/avatar.png',
    }))).toEqual({
      id: USER_ID,
      name: 'Chris',
    });
  });

  it('returns undefined when no user is signed in or the user id is malformed', async () => {
    expect(await readNetlifyIdentity(() => Promise.resolve(null))).toBeUndefined();
    expect(await readNetlifyIdentity(() => Promise.resolve({ id: 'short' }))).toBeUndefined();
    expect(await readNetlifyIdentity(() => Promise.resolve({ id: 'bad/id with spaces' }))).toBeUndefined();
  });
});
