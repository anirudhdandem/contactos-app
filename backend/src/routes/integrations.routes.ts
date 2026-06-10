import { Router } from 'express';
import * as controller from '../controllers/integration.controller';

const router = Router();

router.get('/', controller.listIntegrations);
router.post('/:service', controller.addIntegrationKey);
router.post('/credentials/:id/refresh', controller.refreshIntegration);
router.patch('/credentials/:id', controller.toggleIntegration);
router.delete('/credentials/:id', controller.disconnectIntegration);

export default router;
