import 'express';

declare module 'express-serve-static-core' {
  interface Request {
    user?: {
      userId: string;
      email: string;
      teamId: string;
      role: 'admin' | 'user';
    };
  }
}
