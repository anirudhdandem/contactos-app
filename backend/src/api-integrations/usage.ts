import axios from 'axios';
import { logger } from '../utils/logger';

export interface UsageInfo {
  creditsUsed?: number | null;
  creditsRemaining?: number | null;
  creditsLimit?: number | null;
  planName?: string | null;
  resetAt?: string | null;
}

export interface UsageProbeResult {
  ok: boolean;
  reason?: string;
  usage: UsageInfo;
}

type Probe = (apiKey: string) => Promise<UsageProbeResult>;

const okEmpty = (): UsageProbeResult => ({ ok: true, usage: {} });
const fail = (reason: string): UsageProbeResult => ({ ok: false, reason, usage: {} });

const probeHunter: Probe = async (apiKey) => {
  try {
    const { data } = await axios.get('https://api.hunter.io/v2/account', {
      params: { api_key: apiKey },
      timeout: 10000,
    });
    const d = data?.data;
    const used = d?.requests?.searches?.used ?? null;
    const available = d?.requests?.searches?.available ?? null;
    return {
      ok: true,
      usage: {
        creditsUsed: used,
        creditsLimit: available,
        creditsRemaining:
          available != null && used != null ? Math.max(0, available - used) : null,
        planName: d?.plan_name ?? null,
        resetAt: d?.reset_date ?? null,
      },
    };
  } catch (err: any) {
    return fail(err.response?.data?.errors?.[0]?.details || err.message);
  }
};

/**
 * Snov.io uses OAuth client_credentials. The user stores their credentials as
 * "user_id:secret" and we exchange them for a short-lived access token on
 * every probe / waterfall call.
 */
export async function snovExchangeToken(apiKey: string): Promise<string> {
  const [clientId, clientSecret] = apiKey.split(':');
  if (!clientId || !clientSecret) {
    throw new Error('Snov key must be in "user_id:secret" format');
  }
  const { data } = await axios.post(
    'https://api.snov.io/v1/oauth/access_token',
    {
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    },
    {
      headers: { 'Content-Type': 'application/json' },
      timeout: 10000,
    }
  );
  if (!data?.access_token) {
    throw new Error('Snov did not return an access token. Check your User ID and Secret.');
  }
  return data.access_token;
}

const probeSnov: Probe = async (apiKey) => {
  try {
    const accessToken = await snovExchangeToken(apiKey);
    const { data } = await axios.get('https://api.snov.io/v1/get-balance', {
      params: { access_token: accessToken },
      timeout: 10000,
    });
    const balance = typeof data?.balance === 'number' ? data.balance : null;
    return {
      ok: true,
      usage: {
        creditsRemaining: balance,
        planName: data?.user_name || null,
      },
    };
  } catch (err: any) {
    return fail(err.response?.data?.message || err.message);
  }
};

const probeApollo: Probe = async (apiKey) => {
  try {
    const { data } = await axios.get('https://api.apollo.io/v1/auth/health', {
      headers: { 'X-Api-Key': apiKey, 'Cache-Control': 'no-cache' },
      timeout: 10000,
    });
    if (data?.is_logged_in === false) return fail('Invalid Apollo API key');
    return okEmpty();
  } catch (err: any) {
    return fail(err.response?.data?.error || err.message);
  }
};

// Tavily has no dedicated "account" endpoint, so we validate the key by
// running the smallest possible search. A 401/403 → invalid key; anything
// else (even a 0-result search) → key is good.
const probeTavily: Probe = async (apiKey) => {
  try {
    await axios.post(
      'https://api.tavily.com/search',
      { api_key: apiKey, query: 'ping', max_results: 1, search_depth: 'basic' },
      { timeout: 10000 }
    );
    return okEmpty();
  } catch (err: any) {
    const status = err.response?.status;
    if (status === 401 || status === 403) return fail('Invalid Tavily API key');
    const msg = err.response?.data?.detail || err.response?.data?.error || err.message;
    return fail(msg || 'Tavily probe failed');
  }
};

const PROBES: Record<string, Probe> = {
  hunter: probeHunter,
  snov: probeSnov,
  apollo: probeApollo,
  tavily: probeTavily,
};

export async function probeUsage(service: string, apiKey: string): Promise<UsageProbeResult> {
  const probe = PROBES[service];
  if (!probe) return { ok: true, usage: {} };
  try {
    return await probe(apiKey);
  } catch (err: any) {
    logger.warn({ err: err.message, service }, 'usage probe threw');
    return fail(err.message);
  }
}
