import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { generate } from '../controllers/bodygen.controller.js';

const router = Router();

router.use(authenticate);
router.post('/', generate);

export default router;
