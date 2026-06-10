import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AuthError } from '../utils/errors';
import * as leadService from '../services/lead.service';
import { leadsToCSV } from '../services/csv.service';

export async function listLeads(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId;
    if (!teamId) throw new AuthError();
    const { campaign_id, source, search, limit, offset } = req.query;
    const result = await leadService.listLeads({
      teamId,
      campaignId: campaign_id as string,
      source: source as string,
      role: req.user?.role as string,
      userId: req.user?.userId as string,
      search: search as string,
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
    });
    sendResponse(res, 200, result);
  } catch (err) {
    next(err);
  }
}

export async function getLead(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const lead = await leadService.getLeadById(req.params.id, teamId, userId, role);
    sendResponse(res, 200, { lead });
  } catch (err) {
    next(err);
  }
}

export async function bulkAssign(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { leadIds, assignedToRole, assignedToMemberId } = req.body;
    void leadIds;
    void assignedToRole;
    void assignedToMemberId;
    void teamId;
    const result = await leadService.bulkAssignLeads();
    sendResponse(res, 200, {
      ...result,
      message: 'Bulk assign is no longer supported on the new companies/contacts model.',
    });
  } catch (err) {
    next(err);
  }
}

export async function exportLeads(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { campaign_id, source } = req.query;
    const result = await leadService.listLeads({
      teamId,
      campaignId: campaign_id as string,
      source: source as string,
      role: req.user?.role as string,
      userId: req.user?.userId as string,
      limit: 100000,
    });

    const csv = leadsToCSV(result.leads);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="leads_${Date.now()}.csv"`
    );
    res.send(csv);
  } catch (err) {
    next(err);
  }
}

export async function getStats(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const userId = req.user?.userId;
    const role = req.user?.role;
    const stats = await leadService.getLeadStats(teamId, userId, role);
    sendResponse(res, 200, { stats });
  } catch (err) {
    next(err);
  }
}
