import { logger } from '../utils/logger';
import { publishLog } from '../config/redis';
import {
  getUsableCredentials,
  markCredentialExhausted,
  DecryptedCredential,
} from '../services/integration.service';
import { APIConfig, CreditsExhaustedError } from './types';

export interface RotationOutcome<T> {
  result: T | null;
  /** ID of the credential row that produced the result (or the last one tried). */
  usedCredentialId: string | null;
  /** All credential rows whose keys were marked exhausted during this run. */
  exhaustedCredentialIds: string[];
  /** True if we exhausted every key for this service without a result. */
  ranOutOfKeys: boolean;
}

/**
 * Run a provider call against the team's keys for `service`, rotating to the
 * next key when one signals credit exhaustion. Returns the first non-null
 * result, or null if every active key was tried (or none exist).
 *
 * `callOnce` receives an APIConfig — pass it straight to the provider client.
 * If the provider throws CreditsExhaustedError, we mark that credential
 * exhausted in the DB and try the next one. Any other error propagates up.
 */
export async function runWithKeyRotation<T>(
  campaignId: string,
  teamId: string,
  service: string,
  callOnce: (config: APIConfig) => Promise<T | null>
): Promise<RotationOutcome<T>> {
  const credentials = await getUsableCredentials(teamId, service);

  if (credentials.length === 0) {
    return { result: null, usedCredentialId: null, exhaustedCredentialIds: [], ranOutOfKeys: true };
  }

  const exhaustedCredentialIds: string[] = [];

  for (const cred of credentials) {
    const config: APIConfig = { apiKey: cred.apiKey, isActive: cred.isActive };
    try {
      const result = await callOnce(config);
      return {
        result,
        usedCredentialId: cred.id,
        exhaustedCredentialIds,
        ranOutOfKeys: false,
      };
    } catch (err) {
      if (err instanceof CreditsExhaustedError) {
        await markCredentialExhausted(cred.id);
        exhaustedCredentialIds.push(cred.id);
        await publishLog(
          campaignId,
          JSON.stringify({
            type: 'warn',
            message: `${service}: account ${cred.accountEmail} is out of credits — rotating to next key`,
          })
        );
        logger.warn(
          { service, credentialId: cred.id, accountEmail: cred.accountEmail, detail: err.detail },
          'rotating to next API key after credit exhaustion'
        );
        continue;
      }
      throw err;
    }
  }

  // Every key we had was exhausted.
  return {
    result: null,
    usedCredentialId: null,
    exhaustedCredentialIds,
    ranOutOfKeys: true,
  };
}

/**
 * Convenience: returns just whether there is at least one usable key for the
 * given service. The waterfall uses this to skip a provider entirely instead
 * of logging "no credentials" per company.
 */
export async function hasUsableKey(teamId: string, service: string): Promise<boolean> {
  const creds = await getUsableCredentials(teamId, service);
  return creds.length > 0;
}

export type { DecryptedCredential };
