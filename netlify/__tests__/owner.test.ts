// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler, { config } from '../functions/owner';
import * as identity from '../lib/identity';
import { verifyOwnerId } from '../lib/owner';

const SECRET = 'correct-horse-battery-staple-2026';
const USER_ID = '550e8400-e29b-41d4-a716-446655440000';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('owner function', () => {
  it('answers POST /api/owner with a tight rate limit', () => {
    expect(config.path).toBe('/api/owner');
    expect(config.method).toBe('POST');
    expect(config.rateLimit).toMatchObject({ aggregateBy: ['ip'], windowSize: 180, windowLimit: 10 });
  });

  it('issues a signed browser id when called with an empty body', async () => {
    vi.stubEnv('OWNER_ID_SECRET', SECRET);
    const response = await handler();
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const { ownerId } = await response.json();
    expect(ownerId).toMatch(/^browser:/);
    expect(verifyOwnerId(ownerId)).toBe(true);
  });

  it('issues a deterministic signed netlify owner id and user profile for an authenticated session', async () => {
    vi.stubEnv('OWNER_ID_SECRET', SECRET);
    vi.spyOn(identity, 'readNetlifyIdentity').mockResolvedValue({
      id: USER_ID,
      name: 'Chris Odegard',
      email: 'chris@example.com',
      picture: 'https://example.com/avatar.png',
    });

    const req = () => new Request('http://localhost/api/owner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'netlify' }),
    });

    const first = await handler(req());
    const second = await handler(req());
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    const secondBody = await second.json();
    expect(firstBody.ownerId).toBe(secondBody.ownerId);
    expect(firstBody.ownerId).toMatch(new RegExp(`^netlify:${USER_ID}\\.`));
    expect(verifyOwnerId(firstBody.ownerId, SECRET)).toBe(true);
    expect(firstBody.user).toEqual({
      name: 'Chris Odegard',
      email: 'chris@example.com',
      picture: 'https://example.com/avatar.png',
    });
  });

  it('rejects malformed or unauthenticated Netlify requests', async () => {
    vi.stubEnv('OWNER_ID_SECRET', SECRET);
    vi.spyOn(identity, 'readNetlifyIdentity').mockResolvedValue(undefined);

    const badJson = await handler(new Request('http://localhost/api/owner', { method: 'POST', body: '{nope' }));
    expect(badJson.status).toBe(400);

    const wrongProvider = await handler(new Request('http://localhost/api/owner', { method: 'POST', body: '{}' }));
    expect(wrongProvider.status).toBe(400);

    const unauthenticated = await handler(new Request('http://localhost/api/owner', {
      method: 'POST',
      body: JSON.stringify({ provider: 'netlify' }),
    }));
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toEqual({ error: 'Not signed in with Netlify Identity.' });
  });

  it('reports a missing secret without issuing anything', async () => {
    vi.stubEnv('OWNER_ID_SECRET', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await handler();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Server is not configured.' });
  });

  it('returns 503 when identity lookup throws unexpectedly', async () => {
    vi.stubEnv('OWNER_ID_SECRET', SECRET);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(identity, 'readNetlifyIdentity').mockRejectedValue(new Error('identity timeout'));

    const response = await handler(new Request('http://localhost/api/owner', {
      method: 'POST',
      body: JSON.stringify({ provider: 'netlify' }),
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Authentication service unavailable.' });
  });

  it('rejects oversized bodies via Content-Length and UTF-8 byte length', async () => {
    vi.stubEnv('OWNER_ID_SECRET', SECRET);
    const headerTooBig = await handler(new Request('http://localhost/api/owner', {
      method: 'POST',
      headers: { 'Content-Length': String(100 * 1024) },
      body: '{}',
    }));
    expect(headerTooBig.status).toBe(413);

    // 600 2-byte characters is < 1024 UTF-16 code units but > 1024 bytes
    const multiByteTooBig = await handler(new Request('http://localhost/api/owner', {
      method: 'POST',
      body: JSON.stringify({ provider: 'é'.repeat(600) }),
    }));
    expect(multiByteTooBig.status).toBe(413);
  });
});
