import { Request, Response, NextFunction } from 'express';
import { sendResponse } from '../utils/response';
import { AppError } from '../utils/errors';
import * as teamService from '../services/team.service';
import { DEFAULT_ROLES } from '../config/constants';

export async function listMembers(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const members = await teamService.listTeamMembers(teamId);
    sendResponse(res, 200, { members });
  } catch (err) {
    next(err);
  }
}

export async function addMember(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    const { name, role, email } = req.body;
    if (!name || !role) throw new AppError('name and role are required', 400);
    const member = await teamService.addTeamMember(teamId, name, role, email);
    sendResponse(res, 201, { member, message: 'Team member added' });
  } catch (err) {
    next(err);
  }
}

export async function updateMember(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    await teamService.updateTeamMember(req.params.id, teamId, req.body);
    sendResponse(res, 200, { message: 'Team member updated' });
  } catch (err) {
    next(err);
  }
}

export async function deleteMember(req: Request, res: Response, next: NextFunction) {
  try {
    const teamId = req.user?.teamId!;
    await teamService.removeTeamMember(req.params.id, teamId);
    sendResponse(res, 200, { message: 'Team member removed' });
  } catch (err) {
    next(err);
  }
}

export async function getRoles(_req: Request, res: Response, next: NextFunction) {
  try {
    sendResponse(res, 200, { roles: DEFAULT_ROLES });
  } catch (err) {
    next(err);
  }
}
