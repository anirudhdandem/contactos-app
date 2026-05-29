import bcryptjs from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { query, transaction } from '../config/database';
import { encryptData, decryptData } from '../utils/crypto';
import { AppError, AuthError } from '../utils/errors';

const JWT_SECRET = () => process.env.JWT_SECRET!;
const JWT_EXPIRY = () => (process.env.JWT_EXPIRY || '24h') as SignOptions['expiresIn'];

export interface TokenPayload {
  userId: string;
  email: string;
  teamId: string;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcryptjs.genSalt(10);
  return await bcryptjs.hash(password, salt);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return await bcryptjs.compare(password, hash);
}

export function generateAccessToken(userId: string, email: string, teamId: string): string {
  return jwt.sign({ userId, email, teamId }, JWT_SECRET(), { expiresIn: JWT_EXPIRY() });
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

export async function registerUser(payload: RegisterPayload) {
  const { email, password, teamName, firstName, lastName } = payload;

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    throw new AppError('Email already registered', 400);
  }

  const passwordHash = await hashPassword(password);

  return await transaction(async (client) => {
    const userResult = await client.query(
      `INSERT INTO users (email, password_hash, team_name, first_name, last_name)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, email, team_name, first_name, last_name, twofa_enabled`,
      [email, passwordHash, teamName, firstName || null, lastName || null]
    );
    const user = userResult.rows[0];

    const teamResult = await client.query(
      `INSERT INTO teams (owner_id, name) VALUES ($1, $2) RETURNING id`,
      [user.id, teamName]
    );

    return {
      id: user.id,
      email: user.email,
      teamName: user.team_name,
      teamId: teamResult.rows[0].id,
      twoFAEnabled: user.twofa_enabled,
    };
  });
}

export async function loginUser(email: string, password: string) {
  const result = await query(
    `SELECT u.id, u.email, u.password_hash, u.team_name, u.twofa_enabled, u.twofa_method,
            t.id as team_id
     FROM users u
     LEFT JOIN teams t ON t.owner_id = u.id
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
    },
    accessToken: generateAccessToken(user.id, user.email, teamId),
    refreshToken: generateRefreshToken(user.id),
  };
}

export async function getUserById(userId: string) {
  const result = await query(
    `SELECT u.id, u.email, u.team_name, u.first_name, u.last_name, u.twofa_enabled, u.twofa_method,
            t.id as team_id
     FROM users u
     LEFT JOIN teams t ON t.owner_id = u.id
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
