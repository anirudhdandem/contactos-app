import { Response } from 'express';

export function sendResponse(
  res: Response,
  statusCode: number,
  data: Record<string, any>
): void {
  const isSuccess = statusCode >= 200 && statusCode < 300;
  res.status(statusCode).json({
    success: isSuccess,
    ...data,
    timestamp: new Date().toISOString(),
  });
}

export function sendError(
  res: Response,
  statusCode: number,
  message: string,
  details?: any
): void {
  res.status(statusCode).json({
    success: false,
    message,
    details,
    timestamp: new Date().toISOString(),
  });
}
