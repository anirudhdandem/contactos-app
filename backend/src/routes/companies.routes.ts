import { Router } from 'express';
import multer from 'multer';
import * as controller from '../controllers/company.controller';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

// All /companies routes are accessible to every team member. Row-level
// scoping inside the service narrows the results: non-admins see only the
// companies they've touched via their own lookups; admins see everything.
router.get('/', controller.listCompanies);
router.get('/stats', controller.getStats);
router.get('/export', controller.exportCompaniesCSV);
router.get('/:id', controller.getCompany);
router.post('/upload', upload.single('csv'), controller.uploadInternalDb);
router.delete('/:id/contacts/:contactId', controller.deleteContact);
router.patch('/:id/contacts/:contactId/phone', controller.updateContactPhone);
router.post('/:id/contacts/:contactId/phone/apollo', controller.revealContactPhoneViaApollo);

export default router;
