import { Router } from 'express';
import * as authController from '../controllers/auth.controller';
import { authMiddleware } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';

const router = Router();

router.post('/register', authLimiter, authController.register);
router.post('/login', authLimiter, authController.login);
router.post('/logout', authController.logout);
router.post('/2fa/verify-login', authLimiter, authController.verifyTwoFALogin);

router.get('/current', authMiddleware, authController.getCurrentUser);
router.post('/2fa/setup', authMiddleware, authController.setupTwoFA);
router.post('/2fa/verify-setup', authMiddleware, authController.verifyTwoFASetup);
router.post('/2fa/disable', authMiddleware, authController.disableTwoFA);

export default router;
