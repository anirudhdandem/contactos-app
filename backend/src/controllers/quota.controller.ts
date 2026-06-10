import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError, AuthError } from '../utils/errors';
import * as quotaService from '../services/quota.service';

export async function getMyQuota(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.userId) throw new AuthError();
    const quota = await quotaService.getOrInitQuota(req.user.userId);
    const requests = await quotaService.listQuotaRequestsForUser(req.user.userId);
    sendResponse(res, 200, { quota, requests });
  } catch (err) {
    next(err);
  }
}

export async function createMyQuotaRequest(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.userId) throw new AuthError();
    const { requestedAmount, reason } = req.body || {};
    const amount = Number(requestedAmount);
    if (!Number.isFinite(amount)) {
      throw new AppError('requestedAmount must be a number', 400);
    }
    const request = await quotaService.createQuotaRequest(
      req.user.userId,
      amount,
      typeof reason === 'string' ? reason : undefined
    );
    sendResponse(res, 201, {
      message: 'Quota request submitted. An admin will review it shortly.',
      request,
    });
  } catch (err) {
    next(err);
  }
}

export async function listTeamQuotas(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const quotas = await quotaService.listTeamQuotas(req.user.teamId);
    const pending = await quotaService.listPendingQuotaRequestsForTeam(req.user.teamId);
    sendResponse(res, 200, { quotas, pendingRequests: pending });
  } catch (err) {
    next(err);
  }
}

export async function setUserQuota(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const userId = req.params.userId;
    const { quotaLimit } = req.body || {};
    const newLimit = Number(quotaLimit);
    if (!Number.isFinite(newLimit)) {
      throw new AppError('quotaLimit must be a number', 400);
    }
    const quota = await quotaService.setUserQuotaLimit(userId, newLimit);
    sendResponse(res, 200, { message: 'Quota updated', quota });
  } catch (err) {
    next(err);
  }
}

export async function decideQuotaRequest(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId || !req.user?.userId) throw new AuthError();
    const { decision } = req.body || {};
    if (decision !== 'approved' && decision !== 'rejected') {
      throw new AppError("decision must be 'approved' or 'rejected'", 400);
    }
    await quotaService.decideQuotaRequest(
      req.params.requestId,
      req.user.userId,
      req.user.teamId,
      decision
    );
    sendResponse(res, 200, { message: `Request ${decision}.` });
  } catch (err) {
    next(err);
  }
}
