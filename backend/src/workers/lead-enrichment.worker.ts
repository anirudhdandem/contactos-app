import { logger } from '../utils/logger';
import { CompanyToEnrich } from '../api-integrations/types';
import {
  enrichCompanyWithWaterfall,
  saveEnrichmentResult,
} from '../api-integrations/waterfall';
import {
  updateQueueJobProgress,
  updateCampaignStatus,
} from '../services/campaign.service';

interface EnrichmentJob {
  campaignId: string;
  teamId: string;
  companies: CompanyToEnrich[];
  phoneNumbersEnabled: boolean;
  processingMode: 'bulk' | 'custom';
  roleSelections: Array<{ role: string; requestedCount: number }>;
}

function buildRoleAssignments(
  total: number,
  selections: Array<{ role: string; requestedCount: number }>
): (string | undefined)[] {
  if (!selections || selections.length === 0) return new Array(total).fill(undefined);
  const assignments: string[] = [];
  for (const sel of selections) {
    for (let i = 0; i < sel.requestedCount; i++) {
      assignments.push(sel.role);
    }
  }
  while (assignments.length < total) assignments.push(selections[0].role);
  return assignments.slice(0, total);
}

export async function processJob(job: EnrichmentJob): Promise<void> {
  const { campaignId, teamId, companies, phoneNumbersEnabled, roleSelections } = job;
  logger.info({ campaignId, count: companies.length }, '[Worker] Starting enrichment job');

  await updateQueueJobProgress(campaignId, 0, 0, 'processing');

  const assignments = buildRoleAssignments(companies.length, roleSelections);
  let processed = 0;
  let failed = 0;

  for (let i = 0; i < companies.length; i++) {
    const company = companies[i];
    try {
      const result = await enrichCompanyWithWaterfall(teamId, company, {
        includePhone: phoneNumbersEnabled,
      });
      await saveEnrichmentResult(campaignId, teamId, result, assignments[i]);
      processed++;
    } catch (err) {
      logger.error({ err, company: company.companyName }, '[Worker] Enrichment failed');
      failed++;
    }

    if ((i + 1) % 5 === 0 || i === companies.length - 1) {
      await updateQueueJobProgress(campaignId, processed, failed, 'processing');
    }
  }

  await updateQueueJobProgress(campaignId, processed, failed, 'complete');
  await updateCampaignStatus(campaignId, 'complete');

  logger.info(
    { campaignId, processed, failed },
    '[Worker] Enrichment job complete'
  );
}
