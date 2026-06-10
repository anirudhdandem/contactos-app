import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError } from '../utils/errors';
import * as integrationService from '../services/integration.service';
import { SUPPORTED_SERVICES } from '../config/constants';

export async function listIntegrations(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const credentials = await integrationService.listIntegrations(teamId);

    // Group rows by service so the UI can render one card per provider
    // containing the list of key slots beneath it.
    const services = SUPPORTED_SERVICES.map((service) => {
      const keys = credentials.filter((c) => c.serviceName === service);
      return {
        serviceName: service,
        keys,
      };
    });

    sendResponse(res, 200, { services });
  } catch (err) {
    next(err);
  }
}

export async function addIntegrationKey(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { service } = req.params;
    const { apiKey, accountEmail } = req.body;
    if (!apiKey) throw new AppError('apiKey is required', 400);
    if (!accountEmail) throw new AppError('accountEmail is required', 400);
    const result = await integrationService.addIntegrationKey(
      teamId,
      service,
      accountEmail,
      apiKey
    );
    sendResponse(res, 200, { credential: result, message: 'API key added' });
  } catch (err) {
    next(err);
  }
}

export async function disconnectIntegration(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { id } = req.params;
    await integrationService.disconnectIntegrationById(teamId, id);
    sendResponse(res, 200, { message: 'API key removed' });
  } catch (err) {
    next(err);
  }
}

export async function toggleIntegration(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { id } = req.params;
    const { isActive } = req.body;
    const result = await integrationService.toggleIntegrationActiveById(
      teamId,
      id,
      !!isActive
    );
    sendResponse(res, 200, { credential: result });
  } catch (err) {
    next(err);
  }
}

export async function refreshIntegration(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { id } = req.params;
    const result = await integrationService.refreshIntegrationUsageById(teamId, id);
    sendResponse(res, 200, { credential: result });
  } catch (err) {
    next(err);
  }
}
