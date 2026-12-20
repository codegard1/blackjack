import type { PlayerProfile, PlayerStats, ProfileState } from '../../src/types';
import { isBalanceHistory, isCharacterWorkState, isWorkTaskId } from '../../src/types/Work';

/** The document stored for each owner: the profiles plus when they were last written */
export type ProfileDocument = {
  /** the owner id: a kind prefix and an identifier, such as browser:<uuid> */
  _id: string;
  profiles: ProfileState;
  /** milliseconds since the epoch, set by the server on every write */
  updatedAt: number;
  createdAt: number;
};

/** The largest request body a profiles PUT accepts; twenty-five profiles are about 7 KB */
export const MAX_BODY_BYTES = 16 * 1024;
/** Matches MAX_PROFILES in src/functions/profiles.ts, where creation stops */
const MAX_PROFILES = 50;
/**
 * The computer characters, by profile id. Kept here rather than read from
 * src/characters.ts, which imports SVG portraits; a test holds the two in step.
 */
export const BOT_IDS = ['ogion', 'shevek', 'haber', 'genly-ai'] as const;
const BOT_ID_SET = new Set<string>(BOT_IDS);
const MAX_OPPONENTS = BOT_IDS.length;

/** Safe object map key: no MongoDB operators ($), dots, or prototype-polluting names */
const SAFE_MAP_KEY = /^[A-Za-z0-9_-]{1,64}$/;
const FORBIDDEN_MAP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isSafeMapKey(key: string): boolean {
  return SAFE_MAP_KEY.test(key) && !FORBIDDEN_MAP_KEYS.has(key);
}

/** Known PlayerStats keys accepted and persisted to MongoDB */
export const KNOWN_STAT_KEYS = [
  'numberOfGamesLost',
  'numberOfGamesPlayed',
  'numberOfGamesWon',
  'numberOfTimesBlackjack',
  'numberOfTimesBusted',
  'numberOfTimesSurrendered',
  'totalWinnings',
  'netResult',
  'winLossRatio',
] as const;
const KNOWN_STAT_KEY_SET = new Set<string>(KNOWN_STAT_KEYS);

/**
 * Owner ids are a kind, a colon, an identifier, a dot and a signature (see owner.ts).
 * The kind is `browser` for anonymous play or `netlify` for a signed-in Netlify Identity
 * account. This is the cheap shape check; the signature is verified separately.
 */
const OWNER_ID = /^[a-z]{2,16}:[A-Za-z0-9._-]{8,128}$/;

export function isOwnerId(value: unknown): value is string {
  return typeof value === 'string' && OWNER_ID.test(value);
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export const isStringArray = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) && value.length <= max && value.every((item) => typeof item === 'string');

/** Parse a request body that must be a JSON object, or say why it is not */
export function parseJsonBody(text: string): { body: Record<string, unknown> } | { error: string } {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { error: 'Body is not valid JSON.' };
  }
  return isObject(body) ? { body } : { error: 'Body must be a JSON object.' };
}

/** A count of hands or dollars won: a whole number that is not negative */
const isCount = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;

/**
 * Stats are whole numbers that are not negative, apart from netResult, which falls
 * below zero when a player is down, and winLossRatio, which is a fraction.
 */
function isStat(key: string, value: unknown): boolean {
  if (key === 'netResult') return Number.isSafeInteger(value);
  if (key === 'winLossRatio') return isFiniteNumber(value) && value >= 0;
  return isCount(value);
}

export function isStats(value: unknown): value is PlayerStats {
  if (!isObject(value)) return false;
  const entries = Object.entries(value);
  return entries.every(([key, stat]) => KNOWN_STAT_KEY_SET.has(key) && isStat(key, stat));
}

/** Copy only known PlayerStats keys so unknown keys never reach the database */
export function pickStats(stats: PlayerStats): PlayerStats {
  const entries: [string, number][] = [];
  for (const key of KNOWN_STAT_KEYS) {
    const val = stats[key];
    if (typeof val === 'number') entries.push([key, val]);
  }
  return Object.fromEntries(entries) as PlayerStats;
}

function isProfile(value: unknown): value is PlayerProfile {
  return isObject(value)
    && isText(value.id, 64)
    && isText(value.name, 40)
    && isFiniteNumber(value.createdAt)
    && isStats(value.stats)
    && (value.bank === undefined || (isFiniteNumber(value.bank) && value.bank >= 0))
    && (value.balanceHistory === undefined || isBalanceHistory(value.balanceHistory))
    && (value.work === undefined || isCharacterWorkState(value.work))
    && (value.taskOverride === undefined || isWorkTaskId(value.taskOverride))
    && (value.allowReturn === undefined || typeof value.allowReturn === 'boolean');
}

export function isProfileState(value: unknown): value is ProfileState {
  return isObject(value)
    && Array.isArray(value.profiles)
    && value.profiles.length <= MAX_PROFILES
    && value.profiles.every(isProfile)
    && isText(value.selectedId, 64)
    && isStringArray(value.opponentIds, MAX_OPPONENTS)
    && value.opponentIds.every((id) => BOT_ID_SET.has(id))
    && new Set(value.opponentIds).size === value.opponentIds.length;
}

/** Keep only the fields the document stores, so unknown keys never reach the database */
function pickProfileState(state: ProfileState): ProfileState {
  return {
    profiles: state.profiles.map(({ id, name, createdAt, stats, bank, balanceHistory, work, taskOverride, allowReturn }) => ({
      id,
      name,
      createdAt,
      stats: pickStats(stats),
      ...(bank !== undefined ? { bank } : {}),
      ...(balanceHistory !== undefined ? { balanceHistory: [...balanceHistory] } : {}),
      ...(work !== undefined ? { work: { status: work.status, taskId: work.taskId, daysWorked: work.daysWorked } } : {}),
      ...(taskOverride !== undefined ? { taskOverride } : {}),
      ...(allowReturn !== undefined ? { allowReturn } : {}),
    })),
    selectedId: state.selectedId,
    opponentIds: [...state.opponentIds],
  };
}

/**
 * Parse the body of a profiles PUT: JSON of the form `{ profiles: ProfileState }`.
 * Returns the cleaned profiles, or the reason the body was rejected.
 */
export function parseProfilesBody(text: string): { data: ProfileState } | { error: string } {
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return { error: 'Body too large.' };
  const parsed = parseJsonBody(text);
  if ('error' in parsed) return parsed;
  if (!isProfileState(parsed.body.profiles)) return { error: 'Body must be { profiles: ProfileState }.' };
  return { data: pickProfileState(parsed.body.profiles) };
}
