import { Router } from 'express';
import { z } from 'zod';
import * as authController from '../controllers/auth.controller';
import { authMiddleware } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';
import { validateRequest } from '../middleware/validation';

const router = Router();

const RegisterSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    teamName: z.string().min(1, 'Team name is required'),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
  }),
});

const LoginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(1, 'Password is required'),
  }),
});

const Verify2FASchema = z.object({
  body: z.object({
    tempToken: z.string().min(1, 'Temporary token is required'),
    code: z.string().min(6, 'Code must be at least 6 characters'),
  }),
});

const VerifySetup2FASchema = z.object({
  body: z.object({
    code: z.string().min(6, 'Code is required'),
    method: z.enum(['authenticator', 'email']),
  }),
});

const ForgotPasswordSchema = z.object({
  body: z.object({ email: z.string().email() }),
});

const ResetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(1),
    newPassword: z.string().min(8, 'Password must be at least 8 characters'),
  }),
});

const StartRegisterSchema = RegisterSchema; // same shape
const VerifyRegisterSchema = z.object({
  body: z.object({
    otpToken: z.string().min(1),
    code: z.string().length(6, 'Code must be 6 digits'),
  }),
});

router.post('/register/start', authLimiter, validateRequest(StartRegisterSchema), authController.startRegister);
router.post('/register/verify', authLimiter, validateRequest(VerifyRegisterSchema), authController.verifyRegister);

router.post('/login', authLimiter, validateRequest(LoginSchema), authController.login);
router.post('/logout', authController.logout);
router.post('/2fa/verify-login', authLimiter, validateRequest(Verify2FASchema), authController.verifyTwoFALogin);

router.post('/forgot-password', authLimiter, validateRequest(ForgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password', authLimiter, validateRequest(ResetPasswordSchema), authController.resetPassword);

router.get('/current', authMiddleware, authController.getCurrentUser);
router.post('/2fa/setup', authMiddleware, authController.setupTwoFA);
router.post('/2fa/verify-setup', authMiddleware, validateRequest(VerifySetup2FASchema), authController.verifyTwoFASetup);
router.post('/2fa/disable', authMiddleware, authController.disableTwoFA);

export default router;
