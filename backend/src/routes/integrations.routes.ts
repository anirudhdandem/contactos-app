import { Router } from 'express';
import * as controller from '../controllers/integration.controller';

const router = Router();

router.get('/', controller.listIntegrations);
router.post('/:service', controller.connectIntegration);
router.post('/:service/refresh', controller.refreshIntegration);
router.patch('/:service', controller.toggleIntegration);
router.delete('/:service', controller.disconnectIntegration);

export default router;
