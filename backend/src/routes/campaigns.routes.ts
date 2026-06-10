import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import * as controller from '../controllers/campaign.controller';
import { validateRequest } from '../middleware/validation';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const CreateCampaignSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Lookup name is required'),
    description: z.string().optional(),
    processingMode: z.enum(['bulk', 'custom']).optional(),
    phoneNumbersEnabled: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
    roleSelections: z.string().optional().refine((val) => {
      if (!val) return true;
      try {
        const parsed = JSON.parse(val);
        return Array.isArray(parsed) && parsed.every((r) => r.role && typeof r.requestedCount === 'number');
      } catch {
        return false;
      }
    }, 'roleSelections must be a valid JSON array of {role, requestedCount}'),
  }),
});

router.get('/', controller.listCampaigns);
router.get('/creators', controller.listLookupCreators);
router.post('/', upload.single('csv'), validateRequest(CreateCampaignSchema), controller.createCampaign);
router.get('/:id', controller.getCampaign);
router.delete('/:id', controller.deleteCampaign);
router.post('/:id/process', controller.startProcessing);
router.post('/:id/enrich-remaining', controller.enrichRemaining);
router.post('/:id/companies/:companyId/enrich', controller.enrichSingleCompany);
router.get('/:id/progress', controller.getProgress);
router.get('/:id/live', controller.liveFeed);
router.get('/:id/companies', controller.getLookupCompanies);
router.get('/:id/export', controller.exportLookupCSV);

export default router;
