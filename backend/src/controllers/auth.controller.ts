import { Request, Response, NextFunction } from 'express';
import { AppError, AuthError } from '../utils/errors';
import { sendResponse } from '../utils/response';
import { setSessionData, getAndDeleteRedis, getRedisJSON, deleteRedis } from '../config/redis';
import { randomToken } from '../utils/crypto';
import {
  registerUser,
  loginUser,
  generateTwoFASecret,
  saveTwoFASetup,
  getTwoFADetails,
  verifyTOTPToken,
  generateAccessToken,
  generateRefreshToken,
  getUserById,
  disableTwoFAForUser,
  comparePassword,
} from '../services/auth.service';
import { query } from '../config/database';

export async function register(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, password, teamName, firstName, lastName } = req.body;

    if (!email || !password || !teamName) {
      throw new AppError('Email, password, and team name are required', 400);
    }
    if (password.length < 8) {
      throw new AppError('Password must be at least 8 characters', 400);
    }

    const user = await registerUser({ email, password, teamName, firstName, lastName });
    const accessToken = generateAccessToken(user.id, user.email, user.teamId);
    const refreshToken = generateRefreshToken(user.id);

    sendResponse(res, 201, {
      message: 'Account created successfully',
      user,
      accessToken,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      throw new AppError('Email and password are required', 400);
    }

    const { user, accessToken, refreshToken } = await loginUser(email, password);

    if (user.twoFAEnabled) {
      const tempToken = randomToken(24);
      await setSessionData(
        `2fa:${tempToken}`,
        { userId: user.id, email: user.email, teamId: user.teamId, teamName: user.teamName },
        300
      );

      sendResponse(res, 200, {
        message: '2FA verification required',
        twoFARequired: true,
        twoFAMethod: user.twoFAMethod,
        tempToken,
      });
      return;
    }

    sendResponse(res, 200, {
      message: 'Login successful',
      user,
      accessToken,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(_req: Request, res: Response, next: NextFunction) {
  try {
    sendResponse(res, 200, { message: 'Logout successful' });
  } catch (err) {
    next(err);
  }
}

export async function getCurrentUser(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user?.userId;
    if (!userId) throw new AuthError();
    const user = await getUserById(userId);
    if (!user) throw new AuthError('User not found');
    sendResponse(res, 200, { user });
  } catch (err) {
    next(err);
  }
}

export async function setupTwoFA(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user?.userId;
    const email = req.user?.email;
    const { method } = req.body;

    if (!userId || !email) throw new AuthError();
    if (!['authenticator', 'email'].includes(method)) {
      throw new AppError('Invalid 2FA method', 400);
    }

    const { secret, qrCode, backupCodes } = await generateTwoFASecret(email);

    const setupToken = randomToken(24);
    await setSessionData(
      `2fa:setup:${setupToken}`,
      { secret, backupCodes, method, userId },
      900
    );

    sendResponse(res, 200, {
      message: '2FA setup initiated',
      setupToken,
      qrCode,
      backupCodes,
      method,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyTwoFASetup(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user?.userId;
    const { setupToken, code } = req.body;
    if (!userId || !setupToken || !code) {
      throw new AppError('setupToken and code are required', 400);
    }

    const setupData = await getRedisJSON<{
      secret: string;
      backupCodes: string[];
      method: 'authenticator' | 'email';
      userId: string;
    }>(`2fa:setup:${setupToken}`);

    if (!setupData || setupData.userId !== userId) {
      throw new AppError('Invalid or expired setup token', 400);
    }

    const isValid = verifyTOTPToken(setupData.secret, code);
    if (!isValid) throw new AppError('Invalid verification code', 400);

    await saveTwoFASetup(userId, setupData.secret, setupData.backupCodes, setupData.method);
    await deleteRedis(`2fa:setup:${setupToken}`);

    sendResponse(res, 200, {
      message: '2FA enabled successfully',
      backupCodes: setupData.backupCodes,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyTwoFALogin(req: Request, res: Response, next: NextFunction) {
  try {
    const { tempToken, code } = req.body;
    if (!tempToken || !code) {
      throw new AppError('tempToken and code are required', 400);
    }

    const tempData = await getAndDeleteRedis(`2fa:${tempToken}`);
    if (!tempData) throw new AppError('Invalid or expired 2FA token', 400);
    const parsed = JSON.parse(tempData);

    const twoFADetails = await getTwoFADetails(parsed.userId);
    if (!twoFADetails || !twoFADetails.secret) {
      throw new AppError('2FA not configured', 400);
    }

    const isValid = verifyTOTPToken(twoFADetails.secret, code);
    if (!isValid) throw new AuthError('Invalid 2FA code');

    const accessToken = generateAccessToken(parsed.userId, parsed.email, parsed.teamId);
    const refreshToken = generateRefreshToken(parsed.userId);

    sendResponse(res, 200, {
      message: '2FA verification successful',
      user: {
        id: parsed.userId,
        email: parsed.email,
        teamName: parsed.teamName,
        teamId: parsed.teamId,
        twoFAEnabled: true,
      },
      accessToken,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function disableTwoFA(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = req.user?.userId;
    const { password } = req.body;
    if (!userId || !password) throw new AppError('Password is required', 400);

    const userRow = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    const ok = await comparePassword(password, userRow.rows[0].password_hash);
    if (!ok) throw new AuthError('Invalid password');

    await disableTwoFAForUser(userId);
    sendResponse(res, 200, { message: '2FA disabled successfully' });
  } catch (err) {
    next(err);
  }
}
