import nodemailer, { Transporter } from 'nodemailer';
import { config } from '../config/env';
import { logger } from '../utils/logger';
import { AppError } from '../utils/errors';

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (transporter) return transporter;
  const { host, port, user, pass, secure } = config.smtp;
  if (!host || !user || !pass) {
    throw new AppError(
      'Email sending is not configured on this server. Set SMTP_HOST, SMTP_USER, SMTP_PASS in .env.',
      503
    );
  }
  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
  return transporter;
}

export interface SendEmailArgs {
  to: string;
  subject: string;
  html: string;
  /** Plain-text alternative. Auto-derived from html if omitted. */
  text?: string;
}

export async function sendEmail({ to, subject, html, text }: SendEmailArgs): Promise<void> {
  const t = getTransporter();
  const from = config.smtp.from;
  if (!from) {
    throw new AppError('SMTP_FROM (or SMTP_USER) must be set', 503);
  }
  const plainText = text || html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  try {
    await t.sendMail({ from, to, subject, html, text: plainText });
    logger.info({ to, subject }, 'email sent');
  } catch (err: any) {
    logger.warn({ err: err.message, to, subject }, 'email send failed');
    throw new AppError(`Could not send email: ${err.message}`, 503);
  }
}

/** Inline-styled shell so the email survives Gmail/Outlook CSS stripping. */
function shell(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html><body style="margin:0;background:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#1f2937;">
  <div style="max-width:480px;margin:32px auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:28px;">
    <h1 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#111827;">${title}</h1>
    ${bodyHtml}
    <p style="margin-top:28px;font-size:12px;color:#9ca3af;">ContactOS · Blostem</p>
  </div>
</body></html>`;
}

export function renderResetPasswordEmail(resetUrl: string): { subject: string; html: string } {
  return {
    subject: 'Reset your ContactOS password',
    html: shell(
      'Reset your password',
      `<p style="margin:0 0 12px;font-size:14px;">Someone (hopefully you) requested a password reset. Click the button below to set a new password. The link expires in 15 minutes.</p>
       <p style="margin:20px 0;"><a href="${resetUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:500;font-size:14px;">Set new password</a></p>
       <p style="margin:12px 0 0;font-size:12px;color:#6b7280;">If you didn't request this, ignore this email — your password will stay the same.</p>
       <p style="margin:12px 0 0;font-size:12px;color:#6b7280;">Or paste this URL into your browser:<br/><span style="word-break:break-all;color:#374151;">${resetUrl}</span></p>`
    ),
  };
}

export function renderOTPEmail(code: string, purpose: 'login' | 'signup'): { subject: string; html: string } {
  const heading = purpose === 'signup' ? 'Confirm your email' : 'Your sign-in code';
  const intro =
    purpose === 'signup'
      ? 'Use this code to finish creating your ContactOS account.'
      : 'Use this code to finish signing in to ContactOS.';
  return {
    subject: `${code} is your ContactOS code`,
    html: shell(
      heading,
      `<p style="margin:0 0 12px;font-size:14px;">${intro} It expires in 10 minutes.</p>
       <p style="margin:20px 0;font-size:32px;font-weight:600;letter-spacing:6px;color:#111827;font-family:Menlo,Consolas,monospace;">${code}</p>
       <p style="margin:12px 0 0;font-size:12px;color:#6b7280;">If you didn't request this, ignore this email.</p>`
    ),
  };
}

/** crypto.randomInt — Math.random isn't suitable for auth codes. */
export function generateNumericCode(digits = 6): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { randomInt } = require('crypto') as typeof import('crypto');
  const max = 10 ** digits;
  return String(randomInt(0, max)).padStart(digits, '0');
}
