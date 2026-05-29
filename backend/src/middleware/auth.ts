import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthError } from '../utils/errors';

interface TokenPayload {
  userId: string;
  email: string;
  teamId: string;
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
    };
    next();
  } catch {
    next(new AuthError('Invalid or expired token'));
  }
}
