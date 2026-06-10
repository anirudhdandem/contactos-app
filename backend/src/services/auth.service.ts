import { randomBytes } from 'crypto';
import bcryptjs from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { query, transaction } from '../config/database';
import { encryptData, decryptData } from '../utils/crypto';
import { AppError, AuthError } from '../utils/errors';
import { config } from '../config/env';
import {
  sendEmail,
  renderResetPasswordEmail,
  renderOTPEmail,
  generateNumericCode,
} from './email.service';
import {
  setRedisJSON,
  getRedisJSON,
  getAndDeleteRedis,
} from '../config/redis';
import { logger } from '../utils/logger';

const JWT_SECRET = () => process.env.JWT_SECRET!;
const JWT_EXPIRY = () => (process.env.JWT_EXPIRY || '24h') as SignOptions['expiresIn'];

export interface TokenPayload {
  userId: string;
  email: string;
  teamId: string;
  role: 'admin' | 'user';
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcryptjs.genSalt(10);
  return await bcryptjs.hash(password, salt);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return await bcryptjs.compare(password, hash);
}

export function generateAccessToken(userId: string, email: string, teamId: string, role: string): string {
  return jwt.sign({ userId, email, teamId, role }, JWT_SECRET(), { expiresIn: JWT_EXPIRY() });
}

export function generateRefreshToken(userId: string): string {
  return jwt.sign({ userId }, JWT_SECRET(), { expiresIn: '7d' });
}

export function verifyToken(token: string): TokenPayload {
  try {
    return jwt.verify(token, JWT_SECRET()) as TokenPayload;
  } catch {
    throw new AuthError('Invalid or expired token');
  }
}

export interface RegisterPayload {
  email: string;
  password: string;
  teamName: string;
  firstName?: string;
  lastName?: string;
}

/**
 * The single, well-known admin account. Anyone else who registers is a
 * plain user, even if they happen to register first. Kept in lowercase
 * because we compare against lower(email).
 */
const ADMIN_EMAIL = 'admin@blostem.com';

export async function registerUser(payload: RegisterPayload) {
  const { email, password, teamName, firstName, lastName } = payload;

  if (!email.toLowerCase().endsWith('@blostem.com')) {
    throw new AppError('Registration is restricted to Blostem employees (@blostem.com)', 403);
  }

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    throw new AppError('Email already registered', 400);
  }

  const passwordHash = await hashPassword(password);
  // Role is purely email-based: only admin@blostem.com is ever admin,
  // regardless of signup order.
  const role = email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'user';

  return await transaction(async (client) => {
    // Determine if any teams exist. If so, use the first one. Otherwise, create one.
    const teamRes = await client.query('SELECT id, owner_id FROM teams ORDER BY created_at ASC LIMIT 1');
    let targetTeamId: string;

    if (teamRes.rows.length === 0) {
      // First-ever signup creates the team. The signer's role still comes
      // from the email check above — they are NOT auto-promoted to admin.
      // We must insert the user first without a team_id, then create the team, then update the user.
      const userResult = await client.query(
        `INSERT INTO users (email, password_hash, team_name, first_name, last_name, role)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, email, team_name, first_name, last_name, twofa_enabled`,
        [email, passwordHash, teamName, firstName || null, lastName || null, role]
      );
      const user = userResult.rows[0];

      const newTeamResult = await client.query(
        `INSERT INTO teams (owner_id, name) VALUES ($1, $2) RETURNING id`,
        [user.id, teamName]
      );
      targetTeamId = newTeamResult.rows[0].id;

      await client.query(`UPDATE users SET team_id = $1 WHERE id = $2`, [targetTeamId, user.id]);

      return {
        id: user.id,
        email: user.email,
        teamName: user.team_name,
        teamId: targetTeamId,
        twoFAEnabled: user.twofa_enabled,
        role,
      };
    } else {
      // Team exists, join it
      targetTeamId = teamRes.rows[0].id;
      const userResult = await client.query(
        `INSERT INTO users (email, password_hash, team_name, first_name, last_name, role, team_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, email, team_name, first_name, last_name, twofa_enabled`,
        [email, passwordHash, teamName, firstName || null, lastName || null, role, targetTeamId]
      );
      const user = userResult.rows[0];

      return {
        id: user.id,
        email: user.email,
        teamName: user.team_name,
        teamId: targetTeamId,
        twoFAEnabled: user.twofa_enabled,
        role,
      };
    }
  });
}

export async function loginUser(email: string, password: string) {
  // Mirror the registration gate (auth.service.ts:55): only Blostem employees
  // may sign in, regardless of whether the account predates this restriction.
  if (!email.toLowerCase().endsWith('@blostem.com')) {
    throw new AppError('Access is restricted to Blostem employees (@blostem.com)', 403);
  }

  const result = await query(
    `SELECT u.id, u.email, u.password_hash, u.team_name, u.twofa_enabled, u.twofa_method, u.role, u.team_id
     FROM users u
     WHERE u.email = $1`,
    [email]
  );

  const user = result.rows[0];
  if (!user) throw new AuthError('Invalid email or password');

  const ok = await comparePassword(password, user.password_hash);
  if (!ok) throw new AuthError('Invalid email or password');

  await query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);

  const teamId = user.team_id || user.id;

  return {
    user: {
      id: user.id,
      email: user.email,
      teamName: user.team_name,
      teamId,
      twoFAEnabled: user.twofa_enabled,
      twoFAMethod: user.twofa_method,
      role: user.role,
    },
    accessToken: generateAccessToken(user.id, user.email, teamId, user.role),
    refreshToken: generateRefreshToken(user.id),
  };
}

export async function getUserById(userId: string) {
  const result = await query(
    `SELECT u.id, u.email, u.team_name, u.first_name, u.last_name, u.twofa_enabled, u.twofa_method, u.role, u.team_id
     FROM users u
     WHERE u.id = $1`,
    [userId]
  );
  if (result.rows.length === 0) return null;
  const u = result.rows[0];
  return {
    id: u.id,
    email: u.email,
    teamName: u.team_name,
    firstName: u.first_name,
    lastName: u.last_name,
    teamId: u.team_id,
    twoFAEnabled: u.twofa_enabled,
    twoFAMethod: u.twofa_method,
    role: u.role,
  };
}

export interface TwoFASetup {
  secret: string;
  qrCode: string;
  backupCodes: string[];
}

export async function generateTwoFASecret(userEmail: string): Promise<TwoFASetup> {
  const secret = speakeasy.generateSecret({
    name: `ContactOS (${userEmail})`,
    issuer: 'ContactOS',
    length: 32,
  });
  const qrCode = await QRCode.toDataURL(secret.otpauth_url!);
  const backupCodes = Array.from({ length: 10 }, () =>
    Math.random().toString(36).substring(2, 10).toUpperCase()
  );
  return { secret: secret.base32, qrCode, backupCodes };
}

export function verifyTOTPToken(secret: string, token: string): boolean {
  return speakeasy.totp.verify({ secret, encoding: 'base32', token, window: 2 });
}

export async function saveTwoFASetup(
  userId: string,
  secret: string,
  backupCodes: string[],
  method: 'authenticator' | 'email'
): Promise<void> {
  const encryptedSecret = encryptData(secret);
  const encryptedCodes = encryptData(JSON.stringify(backupCodes));
  await query(
    `UPDATE users
     SET twofa_secret = $1, twofa_backup_codes = $2, twofa_method = $3, twofa_enabled = true
     WHERE id = $4`,
    [encryptedSecret, encryptedCodes, method, userId]
  );
}

/**
 * Enable email-method 2FA for a user. No TOTP secret is stored (we mint a
 * fresh code per login attempt instead), just the backup codes and the
 * method flag.
 */
export async function saveEmailTwoFASetup(
  userId: string,
  backupCodes: string[]
): Promise<void> {
  const encryptedCodes = encryptData(JSON.stringify(backupCodes));
  await query(
    `UPDATE users
     SET twofa_secret = NULL, twofa_backup_codes = $1, twofa_method = 'email', twofa_enabled = true
     WHERE id = $2`,
    [encryptedCodes, userId]
  );
}

/** Mint a 6-digit code for a 2FA setup-confirmation email. */
export async function issueEmailTwoFASetupCode(setupToken: string, userId: string, email: string): Promise<void> {
  const code = generateNumericCode(6);
  await setRedisJSON(
    `2fa:setup-email:${setupToken}`,
    { userId, code },
    10 * 60
  );
  const { subject, html } = renderOTPEmail(code, 'login');
  await sendEmail({ to: email, subject, html });
}

export async function verifyEmailTwoFASetupCode(setupToken: string, userId: string, code: string): Promise<boolean> {
  const stored = await getRedisJSON<{ userId: string; code: string }>(
    `2fa:setup-email:${setupToken}`
  );
  if (!stored || stored.userId !== userId) return false;
  if (stored.code !== code.trim()) return false;
  await getAndDeleteRedis(`2fa:setup-email:${setupToken}`);
  return true;
}

export async function getTwoFADetails(userId: string) {
  const result = await query(
    'SELECT twofa_secret, twofa_backup_codes, twofa_method, twofa_enabled FROM users WHERE id = $1',
    [userId]
  );
  if (!result.rows[0]) return null;
  const row = result.rows[0];
  return {
    twoFAEnabled: row.twofa_enabled,
    twoFAMethod: row.twofa_method,
    secret: row.twofa_secret ? decryptData(row.twofa_secret) : null,
    backupCodes: row.twofa_backup_codes ? JSON.parse(decryptData(row.twofa_backup_codes)) : [],
  };
}

export async function disableTwoFAForUser(userId: string): Promise<void> {
  await query(
    `UPDATE users SET twofa_enabled = false, twofa_secret = NULL, twofa_backup_codes = NULL, twofa_method = NULL WHERE id = $1`,
    [userId]
  );
}

const RESET_TOKEN_TTL_SECONDS = 15 * 60;
const RESET_TOKEN_PREFIX = 'pwreset:';

/**
 * Always returns silently — we deliberately don't reveal whether the email
 * exists, so an attacker can't enumerate accounts. Sends a reset link only
 * when the account does exist AND has the Blostem domain.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized.endsWith('@blostem.com')) return;

  const result = await query(
    'SELECT id, email FROM users WHERE lower(email) = $1',
    [normalized]
  );
  if (result.rows.length === 0) return;
  const user = result.rows[0];

  const token = randomBytes(32).toString('hex');
  await setRedisJSON(
    `${RESET_TOKEN_PREFIX}${token}`,
    { userId: user.id, email: user.email },
    RESET_TOKEN_TTL_SECONDS
  );

  const resetUrl = `${config.frontendUrl.replace(/\/$/, '')}/reset-password?token=${token}`;
  const { subject, html } = renderResetPasswordEmail(resetUrl);
  try {
    await sendEmail({ to: user.email, subject, html });
  } catch (err: any) {
    // Don't bubble SMTP errors to the caller — that would leak that the
    // account exists. Log loudly so an operator can investigate.
    logger.warn({ err: err.message, email: user.email }, 'password-reset email failed');
  }
}

export async function resetPasswordWithToken(token: string, newPassword: string): Promise<void> {
  if (!token || !newPassword) throw new AppError('token and newPassword are required', 400);
  if (newPassword.length < 8) {
    throw new AppError('Password must be at least 8 characters', 400);
  }
  const payload = await getAndDeleteRedis(`${RESET_TOKEN_PREFIX}${token}`);
  if (!payload) throw new AppError('Reset link is invalid or has expired', 400);
  const { userId } = JSON.parse(payload) as { userId: string };

  const passwordHash = await hashPassword(newPassword);
  await query(`UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [
    passwordHash,
    userId,
  ]);
}

const EMAIL_2FA_TTL_SECONDS = 10 * 60;
const EMAIL_2FA_PREFIX = '2fa:email:';

/**
 * Issue a fresh 6-digit code for an email-2FA login. Stored against the
 * tempToken returned by /auth/login. The verify endpoint compares against
 * this and rotates it on success.
 */
export async function issueEmailTwoFACode(
  tempToken: string,
  userId: string,
  email: string
): Promise<void> {
  const code = generateNumericCode(6);
  await setRedisJSON(
    `${EMAIL_2FA_PREFIX}${tempToken}`,
    { userId, code },
    EMAIL_2FA_TTL_SECONDS
  );
  const { subject, html } = renderOTPEmail(code, 'login');
  await sendEmail({ to: email, subject, html });
}

export async function verifyEmailTwoFACode(
  tempToken: string,
  userId: string,
  code: string
): Promise<boolean> {
  const stored = await getRedisJSON<{ userId: string; code: string }>(
    `${EMAIL_2FA_PREFIX}${tempToken}`
  );
  if (!stored || stored.userId !== userId) return false;
  if (stored.code !== code.trim()) return false;
  await getAndDeleteRedis(`${EMAIL_2FA_PREFIX}${tempToken}`);
  return true;
}

const SIGNUP_OTP_TTL_SECONDS = 10 * 60;
const SIGNUP_OTP_PREFIX = 'signup:otp:';

interface PendingSignup {
  email: string;
  passwordHash: string;
  teamName: string;
  firstName?: string;
  lastName?: string;
  code: string;
}

/**
 * Stage 1 of signup: validate, hash the password, mail a 6-digit code, and
 * stash the pending payload in redis under a short-lived token. The account
 * row is NOT created yet — that only happens after verifyAndFinalizeSignup.
 */
export async function startSignupOTP(payload: RegisterPayload): Promise<{ otpToken: string }> {
  const { email, password, teamName, firstName, lastName } = payload;
  if (!email.toLowerCase().endsWith('@blostem.com')) {
    throw new AppError('Registration is restricted to Blostem employees (@blostem.com)', 403);
  }
  if (!password || password.length < 8) {
    throw new AppError('Password must be at least 8 characters', 400);
  }

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length > 0) throw new AppError('Email already registered', 400);

  const passwordHash = await hashPassword(password);
  const code = generateNumericCode(6);
  const otpToken = randomBytes(24).toString('hex');

  const pending: PendingSignup = {
    email,
    passwordHash,
    teamName,
    firstName,
    lastName,
    code,
  };
  await setRedisJSON(`${SIGNUP_OTP_PREFIX}${otpToken}`, pending, SIGNUP_OTP_TTL_SECONDS);

  const { subject, html } = renderOTPEmail(code, 'signup');
  await sendEmail({ to: email, subject, html });

  return { otpToken };
}

/**
 * Stage 2: read the pending payload, check the code, finalize registration
 * with the same role/team logic as the legacy direct register flow.
 */
export async function verifyAndFinalizeSignup(otpToken: string, code: string) {
  const pending = await getRedisJSON<PendingSignup>(`${SIGNUP_OTP_PREFIX}${otpToken}`);
  if (!pending) throw new AppError('Verification code expired — start signup again', 400);
  if (pending.code !== code.trim()) throw new AppError('Invalid verification code', 400);
  await getAndDeleteRedis(`${SIGNUP_OTP_PREFIX}${otpToken}`);

  // Re-check uniqueness (someone could have registered the same email in
  // the 10-minute window between stage 1 and stage 2).
  const dup = await query('SELECT id FROM users WHERE email = $1', [pending.email]);
  if (dup.rows.length > 0) throw new AppError('Email already registered', 400);

  const role = pending.email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'user';

  return await transaction(async (client) => {
    const teamRes = await client.query(
      'SELECT id, owner_id FROM teams ORDER BY created_at ASC LIMIT 1'
    );
    if (teamRes.rows.length === 0) {
      const userResult = await client.query(
        `INSERT INTO users (email, password_hash, team_name, first_name, last_name, role)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, email, team_name, twofa_enabled`,
        [pending.email, pending.passwordHash, pending.teamName, pending.firstName || null, pending.lastName || null, role]
      );
      const user = userResult.rows[0];
      const teamResult = await client.query(
        `INSERT INTO teams (owner_id, name) VALUES ($1, $2) RETURNING id`,
        [user.id, pending.teamName]
      );
      const teamId = teamResult.rows[0].id;
      await client.query(`UPDATE users SET team_id = $1 WHERE id = $2`, [teamId, user.id]);
      return {
        id: user.id,
        email: user.email,
        teamName: user.team_name,
        teamId,
        twoFAEnabled: user.twofa_enabled,
        role,
      };
    }
    const teamId = teamRes.rows[0].id;
    const userResult = await client.query(
      `INSERT INTO users (email, password_hash, team_name, first_name, last_name, role, team_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, email, team_name, twofa_enabled`,
      [pending.email, pending.passwordHash, pending.teamName, pending.firstName || null, pending.lastName || null, role, teamId]
    );
    const user = userResult.rows[0];
    return {
      id: user.id,
      email: user.email,
      teamName: user.team_name,
      teamId,
      twoFAEnabled: user.twofa_enabled,
      role,
    };
  });
}
