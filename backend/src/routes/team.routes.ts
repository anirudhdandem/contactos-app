import { Router } from 'express';
import * as controller from '../controllers/team.controller';

const router = Router();

router.get('/roles', controller.getRoles);
router.get('/members', controller.listMembers);
router.post('/members', controller.addMember);
router.patch('/members/:id', controller.updateMember);
router.delete('/members/:id', controller.deleteMember);

export default router;
