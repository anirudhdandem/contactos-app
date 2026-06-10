import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  // Known operational errors (AppError, AuthError, NotFoundError, etc.)
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  // Malformed JSON in request body
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      success: false,
      message: 'Invalid JSON in request body',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  // Multer file-size limit exceeded
  if (err.message === 'File too large' || (err as any).code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({
      success: false,
      message: 'File exceeds maximum allowed size (50 MB)',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  // Multer unexpected field
  if ((err as any).code === 'LIMIT_UNEXPECTED_FILE') {
    res.status(400).json({
      success: false,
      message: 'Unexpected file field in upload',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  // Everything else is an unhandled/programming error
  logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
  res.status(500).json({
    success: false,
    message: 'Internal server error',
    timestamp: new Date().toISOString(),
  });
}
