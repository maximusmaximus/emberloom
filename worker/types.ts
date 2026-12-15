export interface Env {
  ASSETS?: Fetcher;
  DB: D1Database;
  BLOBS: R2Bucket;
  CONFIG: KVNamespace;
  PAIR_ROOM: DurableObjectNamespace;
  METRICS?: AnalyticsEngineDataset;
  RELEASE_ID: string;
  TEMPLATE_VERSION: string;
  APP_NAME: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_TEST_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_TEST_MODE?: string;
  TURNSTILE_HOSTNAMES?: string;
  SUB_SALT?: string;
  PAGES_URL?: string;
}

export interface SessionRecord {
  accountId: string;
  displayName: string;
  createdAt: number;
  expiresAt: number;
}
