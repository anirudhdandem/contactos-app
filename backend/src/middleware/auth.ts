import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthError, ForbiddenError } from '../utils/errors';

interface TokenPayload {
  userId: string;
  email: string;
  teamId: string;
  role: 'admin' | 'user';
}

export function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return next(new AuthError('Missing or malformed Authorization header'));
  }

  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as TokenPayload;
    req.user = {
      userId: decoded.userId,
      email: decoded.email,
      teamId: decoded.teamId,
      role: decoded.role,
    };
    next();
  } catch {
    next(new AuthError('Invalid or expired token'));
  }
}

/**
 * Gate a route to admin users only. Mount AFTER authMiddleware so req.user is
 * populated. Used on the internal-DB read endpoints — non-admins are only
 * allowed to upload to the DB, not browse it.
 */
export function adminOnly(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) return next(new AuthError());
  if (req.user.role !== 'admin') {
    return next(new ForbiddenError('Admins only'));
  }
  next();
}
