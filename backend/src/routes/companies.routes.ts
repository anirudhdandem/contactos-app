import { Router } from 'express';
import multer from 'multer';
import * as controller from '../controllers/company.controller';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.get('/', controller.listCompanies);
router.get('/stats', controller.getStats);
router.get('/:id', controller.getCompany);
router.post('/upload', upload.single('csv'), controller.uploadInternalDb);

export default router;
