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
  saveEmailTwoFASetup,
  getTwoFADetails,
  verifyTOTPToken,
  generateAccessToken,
  generateRefreshToken,
  getUserById,
  disableTwoFAForUser,
  comparePassword,
  requestPasswordReset,
  resetPasswordWithToken,
  issueEmailTwoFACode,
  verifyEmailTwoFACode,
  issueEmailTwoFASetupCode,
  verifyEmailTwoFASetupCode,
  startSignupOTP,
  verifyAndFinalizeSignup,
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
    const accessToken = generateAccessToken(user.id, user.email, user.teamId, user.role);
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
        { userId: user.id, email: user.email, teamId: user.teamId, teamName: user.teamName, role: user.role },
        300
      );

      // Email-method 2FA: actually mail a 6-digit code now. The verify
      // endpoint compares against this code instead of a TOTP secret.
      if (user.twoFAMethod === 'email') {
        try {
          await issueEmailTwoFACode(tempToken, user.id, user.email);
        } catch (err: any) {
          // Surface a clear error so the UI can fall back rather than
          // showing a permanent loading state.
          throw new AppError(
            `Could not send 2FA code: ${err.message || 'email service unavailable'}`,
            503
          );
        }
      }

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

    // Backup codes are shown to the user once on setup completion, regardless
    // of method — they unlock the account if they lose access to authenticator
    // app or email.
    const backupCodes = Array.from({ length: 10 }, () =>
      Math.random().toString(36).substring(2, 10).toUpperCase()
    );
    const setupToken = randomToken(24);

    if (method === 'authenticator') {
      const { secret, qrCode } = await generateTwoFASecret(email);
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
      return;
    }

    // Email method: no TOTP secret. We send a 6-digit code to the user's
    // email to confirm they actually receive at that address before flipping
    // the flag.
    await setSessionData(
      `2fa:setup:${setupToken}`,
      { backupCodes, method, userId },
      900
    );
    try {
      await issueEmailTwoFASetupCode(setupToken, userId, email);
    } catch (err: any) {
      throw new AppError(
        `Could not send setup code: ${err.message || 'email service unavailable'}`,
        503
      );
    }
    sendResponse(res, 200, {
      message: 'A 6-digit code has been sent to your email. Enter it to enable 2FA.',
      setupToken,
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
      secret?: string;
      backupCodes: string[];
      method: 'authenticator' | 'email';
      userId: string;
    }>(`2fa:setup:${setupToken}`);

    if (!setupData || setupData.userId !== userId) {
      throw new AppError('Invalid or expired setup token', 400);
    }

    let isValid = false;
    if (setupData.method === 'email') {
      isValid = await verifyEmailTwoFASetupCode(setupToken, userId, code);
    } else {
      if (!setupData.secret) throw new AppError('Setup secret missing', 400);
      isValid = verifyTOTPToken(setupData.secret, code);
    }
    if (!isValid) throw new AppError('Invalid verification code', 400);

    if (setupData.method === 'email') {
      await saveEmailTwoFASetup(userId, setupData.backupCodes);
    } else {
      await saveTwoFASetup(userId, setupData.secret!, setupData.backupCodes, setupData.method);
    }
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
    if (!twoFADetails) throw new AppError('2FA not configured', 400);

    // Dispatch by method: authenticator-app compares against TOTP secret;
    // email compares against the 6-digit code we mailed during /login.
    let isValid = false;
    if (twoFADetails.twoFAMethod === 'email') {
      isValid = await verifyEmailTwoFACode(tempToken, parsed.userId, code);
    } else {
      if (!twoFADetails.secret) throw new AppError('2FA not configured', 400);
      isValid = verifyTOTPToken(twoFADetails.secret, code);
    }
    if (!isValid) throw new AuthError('Invalid 2FA code');

    const accessToken = generateAccessToken(parsed.userId, parsed.email, parsed.teamId, parsed.role);
    const refreshToken = generateRefreshToken(parsed.userId);

    sendResponse(res, 200, {
      message: '2FA verification successful',
      user: {
        id: parsed.userId,
        email: parsed.email,
        teamName: parsed.teamName,
        teamId: parsed.teamId,
        role: parsed.role,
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

export async function forgotPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      throw new AppError('email is required', 400);
    }
    // Service is silent about whether the email exists — same response either way.
    await requestPasswordReset(email);
    sendResponse(res, 200, {
      message: 'If that email is registered, a reset link has been sent.',
    });
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const { token, newPassword } = req.body || {};
    if (typeof token !== 'string' || typeof newPassword !== 'string') {
      throw new AppError('token and newPassword are required', 400);
    }
    await resetPasswordWithToken(token, newPassword);
    sendResponse(res, 200, { message: 'Password updated. You can now sign in.' });
  } catch (err) {
    next(err);
  }
}

export async function startRegister(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, password, teamName, firstName, lastName } = req.body || {};
    if (!email || !password || !teamName) {
      throw new AppError('Email, password, and team name are required', 400);
    }
    const { otpToken } = await startSignupOTP({ email, password, teamName, firstName, lastName });
    sendResponse(res, 200, {
      message: 'Verification code sent to your email.',
      otpToken,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyRegister(req: Request, res: Response, next: NextFunction) {
  try {
    const { otpToken, code } = req.body || {};
    if (typeof otpToken !== 'string' || typeof code !== 'string') {
      throw new AppError('otpToken and code are required', 400);
    }
    const user = await verifyAndFinalizeSignup(otpToken, code);
    const accessToken = generateAccessToken(user.id, user.email, user.teamId, user.role);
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
