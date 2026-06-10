import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError, AuthError } from '../utils/errors';
import { uploadToS3 } from '../utils/aws';
import { logger } from '../utils/logger';
import * as campaignService from '../services/campaign.service';
import { setCompanyDomain } from '../services/company.service';
import { smartParseCSV, leadsToCSV, mergeEnrichedCSV } from '../services/csv.service';

export async function listCampaigns(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId;
    const userId = req.user?.userId;
    const role = req.user?.role;
    if (!teamId || !userId) throw new AuthError();
    const status = req.query.status as string | undefined;
    // Admin-only: filter the listing to one creator. The service ignores
    // this for non-admins (they're already limited to their own lookups).
    const creatorUserId =
      role === 'admin' && typeof req.query.creator === 'string' && req.query.creator
        ? (req.query.creator as string)
        : undefined;
    const campaigns = await campaignService.getTeamCampaigns(teamId, {
      status,
      userId,
      role,
      creatorUserId,
    });
    sendResponse(res, 200, { campaigns });
  } catch (err) {
    next(err);
  }
}

export async function listLookupCreators(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId;
    const role = req.user?.role;
    if (!teamId) throw new AuthError();
    if (role !== 'admin') throw new AppError('Admins only', 403);
    const creators = await campaignService.listLookupCreators(teamId);
    sendResponse(res, 200, { creators });
  } catch (err) {
    next(err);
  }
}

export async function getCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const campaign = await campaignService.getCampaignById(req.params.id, teamId, userId, role);
    sendResponse(res, 200, { campaign });
  } catch (err) {
    next(err);
  }
}

export async function createCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId!;
    const { name, description, processingMode, phoneNumbersEnabled, roleSelections } = req.body;
    const file = (req as any).file;

    if (!file) throw new AppError('CSV file is required', 400);
    if (!name) throw new AppError('Lookup name is required', 400);

    const csvText = file.buffer.toString();
    const { rows: allRows, headers, classifications } = smartParseCSV(csvText);

    // Deduplicate companies (multiple contacts → one company entry)
    const seen = new Set<string>();
    const companies = allRows
      .filter((r) => {
        const key = r.companyName.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((r) => ({
        companyName: r.companyName,
        companyUrl: r.companyUrl,
        segment: r.segment,
        requirement: r.requirement,
      }));

    if (companies.length === 0) {
      throw new AppError('CSV must contain a column that looks like a company name with data', 400);
    }

    // Collect unique original rows (one per company, not per contact)
    const seenOriginal = new Set<string>();
    const originalRows = allRows
      .filter((r) => {
        const key = r.companyName.toLowerCase();
        if (seenOriginal.has(key)) return false;
        seenOriginal.add(key);
        return true;
      })
      .map((r) => r.originalRow);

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
      userId,
      name,
      description,
      csvFileUrl: csvUrl,
      csvRowCount: companies.length,
      processingMode: processingMode || 'bulk',
      phoneNumbersEnabled: phoneNumbersEnabled === true || phoneNumbersEnabled === 'true',
      roleSelections: parsedRoles,
      companies,
      originalCsvHeaders: headers,
      originalCsvData: originalRows,
    });

    sendResponse(res, 201, {
      message: 'Lookup created successfully',
      campaign,
      detectedColumns: classifications
        .filter((c) => c.semantic)
        .map((c) => ({ column: c.header, detectedAs: c.semantic, group: c.contactGroup })),
      preview: companies.slice(0, 5),
    });
  } catch (err) {
    next(err);
  }
}

export async function startProcessing(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const result = await campaignService.startCampaignProcessing(req.params.id, teamId, userId, role);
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

export async function enrichRemaining(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const result = await campaignService.requeueLookupEnrichment(req.params.id, teamId, userId, role);
    sendResponse(res, 200, {
      message: result.enqueued === 0
        ? 'Nothing to enrich.'
        : `Re-queued ${result.enqueued} companies for enrichment.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

export async function enrichSingleCompany(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;

    // Deferred-bucket flow: when the frontend's URL-input modal posts a URL
    // for a previously-deferred company, persist it with the strongest source
    // ('manual') before re-enqueuing. The requeue step then reads the
    // updated companies row and the worker will see a real URL.
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (rawUrl) {
      const normalized = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
      try {
        new URL(normalized); // throws if malformed
      } catch {
        throw new AppError('Invalid URL', 400);
      }
      await setCompanyDomain(req.params.companyId, normalized, 'manual');
    }

    // "Available roles" chip click: the user picked a specific title
    // surfaced from the discovered-titles list. Pass it through as an
    // override so the worker enriches for that title only, instead of the
    // lookup-level roleSelections.
    const overrideRoleRaw = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
    const overrideRoles = overrideRoleRaw ? [overrideRoleRaw] : undefined;

    const result = await campaignService.requeueLookupEnrichment(req.params.id, teamId, userId, role, {
      companyIds: [req.params.companyId],
      overrideRoles,
    });
    sendResponse(res, 200, {
      message: result.enqueued === 0
        ? 'Company not found in this lookup.'
        : 'Queued company for re-enrichment.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getLookupCompanies(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const companies = await campaignService.getLookupCompanies(req.params.id, teamId, userId, role);
    sendResponse(res, 200, { companies });
  } catch (err) {
    next(err);
  }
}

export async function getProgress(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const progress = await campaignService.getCampaignProgress(req.params.id, teamId, userId, role);
    sendResponse(res, 200, { progress });
  } catch (err) {
    next(err);
  }
}

export async function deleteCampaign(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    await campaignService.deleteCampaign(req.params.id, teamId, userId, role);
    sendResponse(res, 200, { message: 'Lookup deleted' });
  } catch (err) {
    next(err);
  }
}

export async function exportLookupCSV(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const lookupId = req.params.id;
    const format = req.query.format as string || 'original'; // 'original' or 'flat'
    
    // Validate lookup exists and belongs to team, and user has permission
    const lookup = await campaignService.getCampaignById(lookupId, teamId, userId, role);
    
    // Get all companies with their contacts for this lookup
    const companies = await campaignService.getLookupCompanies(lookupId, teamId);

    const safeName = (lookup.name || 'lookup').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeName}_contacts_${new Date().toISOString().split('T')[0]}.csv`;
    
    // If we have original CSV data stored, use the merged format to preserve
    // the original columns and append enriched contacts alongside
    if (format === 'original' && lookup.original_csv_headers && lookup.original_csv_data) {
      const originalHeaders: string[] = lookup.original_csv_headers;
      const originalRows: Record<string, string>[] = lookup.original_csv_data;

      // Build a map of company name → enriched contacts
      const contactsByCompany = new Map<string, Array<{
        contact_name?: string | null;
        contact_title?: string | null;
        email?: string | null;
        phone?: string | null;
        linkedin_url?: string | null;
        source_api?: string;
      }>>();

      for (const company of companies) {
        const key = company.name.toLowerCase();
        const contacts = (company.contacts || []).map((c: any) => ({
          contact_name: c.name,
          contact_title: c.title,
          email: c.email,
          phone: c.phone,
          linkedin_url: c.linkedin_url,
          source_api: c.source_api,
        }));
        contactsByCompany.set(key, contacts);
      }

      // Find the max contacts across all companies (at least 3)
      const maxContacts = Math.max(
        3,
        ...Array.from(contactsByCompany.values()).map((c) => c.length)
      );

      const csvContent = mergeEnrichedCSV(originalHeaders, originalRows, contactsByCompany, maxContacts);

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csvContent);
      return;
    }
    
    // Fallback: flat format (legacy behavior)
    const leadsToExport: Array<{
      company_name: string;
      email?: string | null;
      phone?: string | null;
      linkedin_url?: string | null;
      contact_name?: string | null;
      contact_title?: string | null;
      source_api: string;
      assigned_to_role?: string | null;
    }> = [];

    for (const company of companies) {
      if (!company.contacts || company.contacts.length === 0) {
        leadsToExport.push({
          company_name: company.name,
          source_api: 'none',
          assigned_to_role: company.requested_role,
        });
      } else {
        for (const contact of company.contacts) {
          leadsToExport.push({
            company_name: company.name,
            email: contact.email,
            phone: contact.phone,
            linkedin_url: contact.linkedin_url,
            contact_name: contact.name,
            contact_title: contact.title,
            source_api: contact.source_api || 'unknown',
            assigned_to_role: company.requested_role,
          });
        }
      }
    }

    const csvContent = leadsToCSV(leadsToExport);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csvContent);
  } catch (err) {
    next(err);
  }
}

export async function liveFeed(req: Request, res: Response) {
  const { id } = req.params;
  const teamId = req.user!.teamId!;
  
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive'
  });
  
  // Send initial ping to establish connection
  res.write(': ping\n\n');
  
  const redis = require('../config/redis').getRedisClient();
  const subscriber = redis.duplicate();
  
  try {
    await subscriber.connect();
    
    // Check if the lookup belongs to the user's team
    const lookup = await campaignService.getCampaignById(id, teamId, req.user!.userId, req.user!.role);
    if (!lookup) {
      res.end();
      return;
    }
    
    const channel = `lookup-logs:${id}`;
    await subscriber.subscribe(channel, (message: string) => {
      res.write(`data: ${message}\n\n`);
    });
    
    // Clean up when client disconnects
    req.on('close', async () => {
      await subscriber.unsubscribe(channel);
      await subscriber.quit();
    });
    
  } catch (err) {
    logger.error({ err }, 'Live feed setup failed');
    if (subscriber.isOpen) {
      await subscriber.quit();
    }
    res.end();
  }
}
