import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError } from '../utils/errors';
import * as integrationService from '../services/integration.service';
import { SUPPORTED_SERVICES } from '../config/constants';

export async function listIntegrations(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const connected = await integrationService.listIntegrations(teamId);
    const connectedMap = new Map(connected.map((c) => [c.serviceName, c]));

    const all = SUPPORTED_SERVICES.map((service) => {
      const found = connectedMap.get(service);
      return found || { serviceName: service, isConnected: false, isActive: false };
    });

    sendResponse(res, 200, { integrations: all });
  } catch (err) {
    next(err);
  }
}

export async function connectIntegration(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { service } = req.params;
    const { apiKey } = req.body;
    if (!apiKey) throw new AppError('apiKey is required', 400);
    const result = await integrationService.connectIntegration(teamId, service, apiKey);
    sendResponse(res, 200, { integration: result, message: 'Integration connected' });
  } catch (err) {
    next(err);
  }
}

export async function disconnectIntegration(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { service } = req.params;
    await integrationService.disconnectIntegration(teamId, service);
    sendResponse(res, 200, { message: 'Integration disconnected' });
  } catch (err) {
    next(err);
  }
}

export async function toggleIntegration(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { service } = req.params;
    const { isActive } = req.body;
    const result = await integrationService.toggleIntegrationActive(teamId, service, !!isActive);
    sendResponse(res, 200, { integration: result });
  } catch (err) {
    next(err);
  }
}

export async function refreshIntegration(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { service } = req.params;
    const result = await integrationService.refreshIntegrationUsage(teamId, service);
    sendResponse(res, 200, { integration: result });
  } catch (err) {
    next(err);
  }
}
