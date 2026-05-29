import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError, AuthError } from '../utils/errors';
import { uploadToS3 } from '../utils/aws';
import * as campaignService from '../services/campaign.service';
import { parseCSV } from '../services/csv.service';

export async function listCampaigns(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId;
    if (!teamId) throw new AuthError();
    const status = req.query.status as string | undefined;
    const campaigns = await campaignService.getTeamCampaigns(teamId, { status });
    sendResponse(res, 200, { campaigns });
  } catch (err) {
    next(err);
  }
}

export async function getCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const campaign = await campaignService.getCampaignById(req.params.id, teamId);
    sendResponse(res, 200, { campaign });
  } catch (err) {
    next(err);
  }
}

export async function createCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { name, description, processingMode, phoneNumbersEnabled, roleSelections } = req.body;
    const file = (req as any).file;

    if (!file) throw new AppError('CSV file is required', 400);
    if (!name) throw new AppError('Lookup name is required', 400);

    const csvText = file.buffer.toString();
    const companies = parseCSV(csvText);

    if (companies.length === 0) {
      throw new AppError('CSV must contain a "Company Name" column with data', 400);
    }

    const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);
    const fileName = `${teamId}/${Date.now()}-${safeName}.csv`;
    const csvUrl = await uploadToS3(fileName, file.buffer);

    let parsedRoles: Array<{ role: string; requestedCount: number }> | undefined;
    if (roleSelections) {
      try {
        parsedRoles = typeof roleSelections === 'string' ? JSON.parse(roleSelections) : roleSelections;
      } catch {
        throw new AppError('roleSelections must be valid JSON', 400);
      }
    }

    const campaign = await campaignService.createCampaign({
      teamId,
      name,
      description,
      csvFileUrl: csvUrl,
      csvRowCount: companies.length,
      processingMode: processingMode || 'bulk',
      phoneNumbersEnabled: phoneNumbersEnabled === true || phoneNumbersEnabled === 'true',
      roleSelections: parsedRoles,
      companies,
    });

    sendResponse(res, 201, {
      message: 'Lookup created successfully',
      campaign,
      preview: companies.slice(0, 5),
    });
  } catch (err) {
    next(err);
  }
}

export async function startProcessing(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const force = req.body?.force === true || req.query?.force === 'true';
    const result = await campaignService.startCampaignProcessing(req.params.id, teamId, { force });
    sendResponse(res, 200, {
      message:
        result.enqueued === 0
          ? 'All companies already had contacts in the internal database — nothing to enrich.'
          : `Queued ${result.enqueued} companies for external enrichment${
              result.skipped ? ` (${result.skipped} skipped — already in internal DB)` : ''
            }.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getLookupCompanies(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const companies = await campaignService.getLookupCompanies(req.params.id, teamId);
    sendResponse(res, 200, { companies });
  } catch (err) {
    next(err);
  }
}

export async function getProgress(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const progress = await campaignService.getCampaignProgress(req.params.id, teamId);
    sendResponse(res, 200, { progress });
  } catch (err) {
    next(err);
  }
}

export async function deleteCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    await campaignService.deleteCampaign(req.params.id, teamId);
    sendResponse(res, 200, { message: 'Lookup deleted' });
  } catch (err) {
    next(err);
  }
}
