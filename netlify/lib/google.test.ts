// @vitest-environment node
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_JWKS_URL, JWKS_REFETCH_COOLDOWN_MS, readGoogleClientId, resetGoogleKeys, verifyGoogleCredential } from './google';
import { ConfigError } from './mongo';

const CLIENT_ID = '1234567890-abcdef.apps.googleusercontent.com';
const KID = 'test-google-key-1';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };

function makeToken(
  payloadOverrides: Record<string, unknown> = {},
  headerOverrides: Record<string, unknown> = {},
  signingKey = privateKey,
): string {
  const header = { alg: 'RS256', typ: 'JWT', kid: KID, ...headerOverrides };
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: '107691503500061507151',
    name: 'Chris Odegard',
    email: 'chris@example.com',
    email_verified: true,
    picture: 'https://lh3.googleusercontent.com/a/avatar',
    iat: nowSec - 60,
    exp: nowSec + 3600,
    ...payloadOverrides,
  };
  const headerPart = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signaturePart = sign('RSA-SHA256', Buffer.from(`${headerPart}.${payloadPart}`), signingKey).toString('base64url');
  return `${headerPart}.${payloadPart}.${signaturePart}`;
}

beforeEach(() => {
  resetGoogleKeys();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
    }),
  ));
});

afterEach(() => {
  resetGoogleKeys();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('readGoogleClientId', () => {
  it('reads VITE_GOOGLE_CLIENT_ID and throws ConfigError when absent', () => {
    expect(() => readGoogleClientId({})).toThrow(new ConfigError('VITE_GOOGLE_CLIENT_ID is not set'));
    expect(readGoogleClientId({ VITE_GOOGLE_CLIENT_ID: ` ${CLIENT_ID} ` })).toBe(CLIENT_ID);
  });
});

describe('verifyGoogleCredential', () => {
  it('verifies a valid Google ID token and caches the JWK set across calls', async () => {
    const token = makeToken();
    const identity = await verifyGoogleCredential(token, CLIENT_ID);
    expect(identity).toEqual({
      sub: '107691503500061507151',
      name: 'Chris Odegard',
      email: 'chris@example.com',
      picture: 'https://lh3.googleusercontent.com/a/avatar',
    });

    await verifyGoogleCredential(token, CLIENT_ID);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(GOOGLE_JWKS_URL);
  });

  it('falls back to given_name or email prefix when name is absent', async () => {
    const withGiven = makeToken({ name: undefined, given_name: 'Chris', picture: 'http://not-https' });
    expect(await verifyGoogleCredential(withGiven, CLIENT_ID)).toEqual({
      sub: '107691503500061507151',
      name: 'Chris',
      email: 'chris@example.com',
    });

    const withEmailOnly = makeToken({ name: undefined, email: 'player@example.com', picture: undefined });
    expect(await verifyGoogleCredential(withEmailOnly, CLIENT_ID)).toEqual({
      sub: '107691503500061507151',
      name: 'player',
      email: 'player@example.com',
    });
  });

  it('rejects malformed, expired, wrong-audience, wrong-issuer, or tampered tokens', async () => {
    expect(await verifyGoogleCredential('not-a-jwt', CLIENT_ID)).toBeUndefined();
    expect(await verifyGoogleCredential(makeToken({}, { alg: 'HS256' }), CLIENT_ID)).toBeUndefined();
    expect(await verifyGoogleCredential(makeToken({ iss: 'https://evil.example.com' }), CLIENT_ID)).toBeUndefined();
    expect(await verifyGoogleCredential(makeToken({ aud: 'other-client' }), CLIENT_ID)).toBeUndefined();
    expect(await verifyGoogleCredential(makeToken({ exp: Math.floor(Date.now() / 1000) - 300 }), CLIENT_ID)).toBeUndefined();
    expect(await verifyGoogleCredential(makeToken({ sub: 'short' }), CLIENT_ID)).toBeUndefined();

    const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    expect(await verifyGoogleCredential(makeToken({}, {}, otherKey), CLIENT_ID)).toBeUndefined();
  });

  it('rejects malformed JWT segments and future nbf claims', async () => {
    expect(await verifyGoogleCredential('a.b', CLIENT_ID)).toBeUndefined();
    expect(await verifyGoogleCredential('..', CLIENT_ID)).toBeUndefined();
    expect(await verifyGoogleCredential('not-json.not-json.sig', CLIENT_ID)).toBeUndefined();
    const futureNbf = Math.floor(Date.now() / 1000) + 300;
    expect(await verifyGoogleCredential(makeToken({ nbf: futureNbf }), CLIENT_ID)).toBeUndefined();
  });

  it('omits unverified email and does not derive display name from it', async () => {
    const unverified = makeToken({ name: undefined, email: 'unverified@example.com', email_verified: false, picture: undefined });
    expect(await verifyGoogleCredential(unverified, CLIENT_ID)).toEqual({
      sub: '107691503500061507151',
      name: 'Google Player',
    });

    const missingFlag = makeToken({ name: 'Chris', email: 'unverified@example.com', email_verified: undefined, picture: undefined });
    expect(await verifyGoogleCredential(missingFlag, CLIENT_ID)).toEqual({
      sub: '107691503500061507151',
      name: 'Chris',
    });
  });

  it('throttles JWKS refetch on unknown kid, shares in-flight fetches, and supports key rotation after cooldown', async () => {
    const { publicKey: pub2, privateKey: priv2 } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk2 = { ...pub2.export({ format: 'jwk' }), kid: 'rotated-key-2', alg: 'RS256', use: 'sig' };

    const fetchMock = vi.mocked(fetch);
    // Concurrent initial fetches share one outbound request
    const token1 = makeToken();
    const [r1, r2] = await Promise.all([
      verifyGoogleCredential(token1, CLIENT_ID),
      verifyGoogleCredential(token1, CLIENT_ID),
    ]);
    expect(r1?.sub).toBe('107691503500061507151');
    expect(r2?.sub).toBe('107691503500061507151');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Unknown kid within cooldown does not trigger refetch
    const rotatedToken = makeToken({}, { kid: 'rotated-key-2' }, priv2);
    expect(await verifyGoogleCredential(rotatedToken, CLIENT_ID)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // After cooldown expires, unknown kid triggers a refetch and verifies with the rotated key
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + JWKS_REFETCH_COOLDOWN_MS + 1000);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ keys: [jwk, jwk2] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
      }),
    );
    try {
      const rotatedIdentity = await verifyGoogleCredential(rotatedToken, CLIENT_ID);
      expect(rotatedIdentity?.sub).toBe('107691503500061507151');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('throws when Google JWKS endpoint returns a non-200 status', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('error', { status: 502 }));
    await expect(verifyGoogleCredential(makeToken(), CLIENT_ID)).rejects.toThrow('Google certs responded with 502');
  });
});
