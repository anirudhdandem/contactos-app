import { logger } from '../utils/logger';
import { CompanyToEnrich } from '../api-integrations/types';
import { enrichCompanyWithWaterfall } from '../api-integrations/waterfall';
import { updateQueueJobProgress, updateCampaignStatus } from '../services/campaign.service';
import { markCompanyPendingUserAction } from '../services/company.service';
import { publishLog } from '../config/redis';
import { query } from '../config/database';
import { matchesRole } from '../utils/normalize';

interface EnrichmentJob {
  campaignId: string;
  teamId: string;
  companies: CompanyToEnrich[];
  phoneNumbersEnabled: boolean;
  processingMode: 'bulk' | 'custom';
  roleSelections: Array<{ role: string; requestedCount: number }>;
}

async function enrichWithRetry(
  campaignId: string,
  teamId: string,
  company: CompanyToEnrich,
  opts: { includePhone: boolean; roleGaps: Record<string, number> },
  maxRetries = 2
) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await enrichCompanyWithWaterfall(campaignId, teamId, company, opts);
    } catch (err: any) {
      const isLastAttempt = attempt === maxRetries;
      if (isLastAttempt) throw err;

      const delay = Math.min(1000 * 2 ** attempt, 10000);
      logger.warn(
        { attempt: attempt + 1, maxRetries, company: company.companyName, delay },
        '[Worker] Enrichment failed, retrying after backoff'
      );
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw new Error('Retry exhausted');
}

function chunkArray<T>(array: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    result.push(array.slice(i, i + size));
  }
  return result;
}

export async function processJob(job: EnrichmentJob): Promise<void> {
  const { campaignId, teamId, companies, phoneNumbersEnabled, roleSelections } = job;
  logger.info({ campaignId, count: companies.length, roleSelections: JSON.stringify(roleSelections) }, '[Worker] Starting enrichment job');

  await updateQueueJobProgress(campaignId, 0, 0, 'processing');

  let processed = 0;
  let failed = 0;

  const CONCURRENCY_LIMIT = 10;
  const chunks = chunkArray(companies, CONCURRENCY_LIMIT);

  for (const chunk of chunks) {
    await Promise.all(
      chunk.map(async (company) => {
        try {
          if (!company.id) {
            logger.warn({ company: company.companyName }, '[Worker] Skipping — no company ID');
            processed++;
            return;
          }

          // URL-gating: the CSV must provide a URL. Companies without one
          // are deferred to a user-action bucket; the frontend prompts the
          // user to supply a URL, which then triggers on-demand enrichment.
          if (!company.companyUrl || company.companyUrl.trim() === '') {
            await markCompanyPendingUserAction(company.id);
            await publishLog(
              campaignId,
              JSON.stringify({
                type: 'warn',
                message: `${company.companyName}: no URL — deferred to user-action bucket`,
              })
            );
            logger.info({ company: company.companyName }, '[Worker] Skipping — no URL, deferred to user-action');
            processed++;
            return;
          }

          const existingResult = await query('SELECT title FROM contacts WHERE company_id = $1', [company.id]);
          const existingTitles = existingResult.rows.map(r => r.title || '');

          const selections = roleSelections && roleSelections.length > 0 
            ? roleSelections 
            : [{ role: 'Any', requestedCount: 1 }];

          logger.info({ company: company.companyName, companyUrl: company.companyUrl, selections: JSON.stringify(selections), existingTitles }, '[Worker] Computing role gaps');

          const roleGaps: Record<string, number> = {};
          let totalGap = 0;

          for (const sel of selections) {
            let matchCount = 0;
            if (sel.role !== 'Any') {
              for (const title of existingTitles) {
                if (matchesRole(sel.role, title)) {
                  matchCount++;
                }
              }
            }
            const gap = Math.max(0, sel.requestedCount - matchCount);
            logger.info({ role: sel.role, requestedCount: sel.requestedCount, matchCount, gap }, '[Worker] Role gap calculation');
            if (gap > 0) {
              roleGaps[sel.role] = gap;
              totalGap += gap;
            }
          }

          logger.info({ company: company.companyName, totalGap, roleGaps }, '[Worker] Gap result');

          if (totalGap > 0) {
            logger.info({ company: company.companyName, roleGaps }, '[Worker] Starting waterfall enrichment');
            await enrichWithRetry(campaignId, teamId, company, {
              includePhone: phoneNumbersEnabled,
              roleGaps
            });
            logger.info({ company: company.companyName }, '[Worker] Waterfall enrichment complete');
          } else {
            logger.info({ company: company.companyName }, '[Worker] Skipping — no gap to fill');
          }

          processed++;
        } catch (err) {
          logger.error(
            { err, company: company.companyName, campaignId },
            '[Worker] Enrichment failed after retries'
          );
          failed++;
        }
      })
    );

    await updateQueueJobProgress(campaignId, processed, failed, 'processing');
  }

  const finalStatus = failed === companies.length && companies.length > 0 ? 'failed' : 'complete';
  await updateQueueJobProgress(campaignId, processed, failed, finalStatus === 'failed' ? 'failed' : 'complete');
  await updateCampaignStatus(campaignId, finalStatus === 'failed' ? 'error' : 'complete');

  logger.info(
    { campaignId, processed, failed, total: companies.length },
    '[Worker] Enrichment job complete'
  );
}
