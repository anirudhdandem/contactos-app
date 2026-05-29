import { Router } from 'express';
import multer from 'multer';
import * as controller from '../controllers/campaign.controller';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.get('/', controller.listCampaigns);
router.post('/', upload.single('csv'), controller.createCampaign);
router.get('/:id', controller.getCampaign);
router.delete('/:id', controller.deleteCampaign);
router.post('/:id/process', controller.startProcessing);
router.get('/:id/progress', controller.getProgress);
router.get('/:id/companies', controller.getLookupCompanies);

export default router;
