import { Router } from 'express';
import * as controller from '../controllers/quota.controller';
import { adminOnly } from '../middleware/auth';

const router = Router();

// Self-service
router.get('/me/apollo-quota', controller.getMyQuota);
router.post('/me/apollo-quota/request', controller.createMyQuotaRequest);

// Admin
router.get('/admin/apollo-quotas', adminOnly, controller.listTeamQuotas);
router.patch('/admin/apollo-quotas/:userId', adminOnly, controller.setUserQuota);
router.post('/admin/apollo-quota-requests/:requestId/decide', adminOnly, controller.decideQuotaRequest);

export default router;
