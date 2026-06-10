import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError, AuthError } from '../utils/errors';
import * as companyService from '../services/company.service';
import { parseCompaniesAndContactsCSV, companiesToCSV } from '../services/csv.service';

export async function listCompanies(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const { search, segment, has_contacts, recently_verified, needs_refresh, limit, offset } = req.query;
    const result = await companyService.listCompanies({
      search: search as string,
      segment: segment as string,
      hasContacts: has_contacts === 'true' ? true : has_contacts === 'false' ? false : undefined,
      recentlyVerified: recently_verified === 'true',
      needsRefresh: needs_refresh === 'true',
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
      userId: req.user.userId,
      role: req.user.role,
    });
    sendResponse(res, 200, result);
  } catch (err) {
    next(err);
  }
}

export async function getCompany(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const company = await companyService.getCompanyById(req.params.id, {
      userId: req.user.userId,
      role: req.user.role,
    });
    sendResponse(res, 200, { company });
  } catch (err) {
    next(err);
  }
}

export async function getStats(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId;
    if (!teamId) throw new AuthError();
    const stats = await companyService.getCompanyStats(teamId);
    sendResponse(res, 200, { stats });
  } catch (err) {
    next(err);
  }
}

export async function exportCompaniesCSV(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const { search, segment, has_contacts, recently_verified, needs_refresh } = req.query;
    const rows = await companyService.exportCompanies({
      search: search as string,
      segment: segment as string,
      hasContacts: has_contacts === 'true' ? true : has_contacts === 'false' ? false : undefined,
      recentlyVerified: recently_verified === 'true',
      needsRefresh: needs_refresh === 'true',
      userId: req.user.userId,
      role: req.user.role,
    });
    const csv = companiesToCSV(rows);
    const filename = `companies_${new Date().toISOString().split('T')[0]}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
}

export async function deleteContact(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    await companyService.deleteContact(req.params.contactId, req.user.teamId);
    sendResponse(res, 200, { message: 'Contact deleted' });
  } catch (err) {
    next(err);
  }
}

export async function updateContactPhone(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const { phone } = req.body || {};
    if (typeof phone !== 'string' || !phone.trim()) {
      throw new AppError('phone is required', 400);
    }
    const contact = await companyService.updateContactPhone(
      req.params.contactId,
      req.user.teamId,
      phone,
      { userId: req.user.userId, role: req.user.role }
    );
    sendResponse(res, 200, { contact, message: 'Phone updated' });
  } catch (err) {
    next(err);
  }
}

export async function revealContactPhoneViaApollo(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user?.teamId) throw new AuthError();
    const result = await companyService.revealContactPhoneViaApollo(
      req.params.contactId,
      req.user.teamId,
      { userId: req.user.userId, role: req.user.role }
    );
    sendResponse(res, 200, result);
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
