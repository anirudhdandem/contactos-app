import { Router } from 'express';
import * as controller from '../controllers/lead.controller';

const router = Router();

router.get('/', controller.listLeads);
router.get('/stats', controller.getStats);
router.get('/export', controller.exportLeads);
router.post('/bulk-assign', controller.bulkAssign);
router.get('/:id', controller.getLead);

export default router;
