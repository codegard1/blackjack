import { Db, MongoClient, MongoClientOptions } from 'mongodb';

/**
 * Thrown when the function's environment variables are missing. Netlify sets
 * MONGODB_URI and MONGODB_DB from the site's environment variables; locally they
 * come from a .env file loaded by vite.config.ts.
 */
export class ConfigError extends Error {}

/**
 * Options tuned for serverless use. Each function instance holds its own pool, so
 * keep it small, and fail fast when the cluster cannot be reached instead of
 * waiting out the driver's thirty second default.
 */
export const CLIENT_OPTIONS: MongoClientOptions = {
  maxPoolSize: 2,
  maxIdleTimeMS: 60_000,
  socketTimeoutMS: 30_000,
  serverSelectionTimeoutMS: 5000,
};

/** The collection that holds each owner's profiles document */
export const PROFILES_COLLECTION = 'profiles';

/** The collection that holds each owner's game in progress */
export const GAMES_COLLECTION = 'games';

/** The collection that holds each owner's app settings */
export const SETTINGS_COLLECTION = 'settings';

/** The collection that holds the characters' stats summed across every owner */
export const NPC_STATS_COLLECTION = 'npcStats';

/** The collection that records what each owner has already added to those sums */
export const NPC_LEDGER_COLLECTION = 'npcLedger';

let client: MongoClient | undefined;

/** Read the connection settings, or throw a ConfigError naming what is missing */
export function readConfig(env: NodeJS.ProcessEnv = process.env): { uri: string; dbName: string } {
  const uri = env.MONGODB_URI;
  const dbName = env.MONGODB_DB;
  if (!uri) throw new ConfigError('MONGODB_URI is not set');
  if (!dbName) throw new ConfigError('MONGODB_DB is not set');
  return { uri, dbName };
}

/**
 * The one MongoClient for this function instance. It lives at module scope so warm
 * invocations reuse its connections, as MongoDB recommends for serverless functions.
 * The driver connects on first use and the client is never closed.
 *
 * A first connection that fails leaves the client holding a closed topology, and the
 * driver then fails every later operation at once instead of connecting again. So a
 * client whose topology closes is dropped, and the next call builds a new one.
 */
export function getClient(): MongoClient {
  if (!client) {
    const { uri } = readConfig();
    const created = new MongoClient(uri, CLIENT_OPTIONS);
    created.on('topologyClosed', () => {
      if (client === created) client = undefined;
    });
    client = created;
  }
  return client;
}

/** The application database on the shared client */
export function getDb(): Db {
  return getClient().db(readConfig().dbName);
}

/** Drop the cached client so the next call builds a new one; for tests */
export function resetClient(): void {
  client = undefined;
}
