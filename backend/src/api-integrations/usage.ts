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

const probeLusha: Probe = async (apiKey) => {
  try {
    // Lusha doesn't expose a credits endpoint publicly; do a cheap validation call.
    await axios.get('https://api.lusha.com/company', {
      params: { domain: 'example.com' },
      headers: { api_key: apiKey },
      timeout: 10000,
      validateStatus: (s) => s < 500, // 404 (company not found) is fine — key is valid
    });
    return okEmpty();
  } catch (err: any) {
    if (err.response?.status === 401 || err.response?.status === 403) {
      return fail('Invalid Lusha API key');
    }
    return fail(err.message);
  }
};

const probeProxycurl: Probe = async (apiKey) => {
  try {
    const { data } = await axios.get('https://nubela.co/proxycurl/api/credit-balance', {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 10000,
    });
    const remaining = typeof data?.credit_balance === 'number' ? data.credit_balance : null;
    return {
      ok: true,
      usage: { creditsRemaining: remaining },
    };
  } catch (err: any) {
    return fail(err.response?.data?.description || err.message);
  }
};

const probeDatagma: Probe = async (apiKey) => {
  try {
    // Datagma doesn't publicly expose a credits endpoint; validate by hitting
    // a cheap company-info call. 200/404 both indicate a working key.
    const res = await axios.get(
      'https://gateway.datagma.net/api/ingress/v8/companyInfo',
      {
        params: { company: 'example.com', apiId: apiKey },
        timeout: 10000,
        validateStatus: (s) => s < 500,
      }
    );
    if (res.status === 401 || res.status === 403) return fail('Invalid Datagma API key');
    return okEmpty();
  } catch (err: any) {
    return fail(err.message);
  }
};

const probeSkrapp: Probe = async (apiKey) => {
  try {
    const res = await axios.get('https://api.skrapp.io/api/v3/profile', {
      headers: { 'X-Access-Key': apiKey },
      timeout: 10000,
      validateStatus: (s) => s < 500,
    });
    if (res.status === 401 || res.status === 403) return fail('Invalid Skrapp API key');
    const remaining =
      typeof res.data?.remainingQuota === 'number'
        ? res.data.remainingQuota
        : typeof res.data?.credits_remaining === 'number'
          ? res.data.credits_remaining
          : null;
    const used =
      typeof res.data?.usedQuota === 'number'
        ? res.data.usedQuota
        : typeof res.data?.credits_used === 'number'
          ? res.data.credits_used
          : null;
    return {
      ok: true,
      usage: {
        creditsRemaining: remaining,
        creditsUsed: used,
        planName: res.data?.plan || res.data?.plan_name || null,
      },
    };
  } catch (err: any) {
    return fail(err.message);
  }
};

const probeProspeo: Probe = async (apiKey) => {
  try {
    const { data } = await axios.get('https://api.prospeo.io/account-information', {
      headers: { 'X-KEY': apiKey },
      timeout: 10000,
    });
    if (data?.error) return fail(data.error_code || 'Invalid Prospeo API key');
    const resp = data?.response;
    return {
      ok: true,
      usage: {
        creditsRemaining: resp?.remaining_credits ?? null,
        creditsUsed: resp?.used_credits ?? null,
        planName: resp?.current_plan ?? null,
        resetAt: resp?.next_quota_renewal_date ?? null,
      },
    };
  } catch (err: any) {
    if (err.response?.status === 401) return fail('Invalid Prospeo API key');
    return fail(err.message);
  }
};

const PROBES: Record<string, Probe> = {
  hunter: probeHunter,
  snov: probeSnov,
  apollo: probeApollo,
  lusha: probeLusha,
  proxycurl: probeProxycurl,
  datagma: probeDatagma,
  skrapp: probeSkrapp,
  prospeo: probeProspeo,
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
