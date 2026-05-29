import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError, AuthError } from '../utils/errors';
import * as companyService from '../services/company.service';
import { parseCompaniesAndContactsCSV } from '../services/csv.service';

export async function listCompanies(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const { search, segment, has_contacts, limit, offset } = req.query;
    const result = await companyService.listCompanies({
      search: search as string,
      segment: segment as string,
      hasContacts: has_contacts === 'true',
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
    });
    sendResponse(res, 200, result);
  } catch (err) {
    next(err);
  }
}

export async function getCompany(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const company = await companyService.getCompanyById(req.params.id);
    sendResponse(res, 200, { company });
  } catch (err) {
    next(err);
  }
}

export async function getStats(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const stats = await companyService.getCompanyStats();
    sendResponse(res, 200, { stats });
  } catch (err) {
    next(err);
  }
}

/** POST /api/db/upload — bulk-import a CSV of companies + contacts. */
export async function uploadInternalDb(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId;
    if (!teamId) throw new AuthError();

    const file = (req as any).file;
    if (!file) throw new AppError('CSV file is required', 400);

    const csvText = file.buffer.toString();
    const rows = parseCompaniesAndContactsCSV(csvText);
    if (rows.length === 0) {
      throw new AppError(
        'CSV must contain at least a company_name column with values',
        400
      );
    }

    const result = await companyService.bulkImport(rows, teamId);
    sendResponse(res, 201, {
      message: 'Internal database updated',
      ...result,
      rowsProcessed: rows.length,
    });
  } catch (err) {
    next(err);
  }
}
