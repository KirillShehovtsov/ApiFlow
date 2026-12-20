import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { getAll, create, update, remove, run, getRuns, getRun } from '../controllers/collection.controller.js';
import { exportCol, importCol } from '../controllers/importexport.controller.js';

const router = Router();

router.use(authenticate);

router.get('/', getAll);
router.post('/', create);
router.post('/import', importCol);        // POST /api/collections/import
router.get('/runs/:runId', getRun);       // GET  /api/collections/runs/:runId
router.get('/:id/export', exportCol);     // GET  /api/collections/:id/export
router.post('/:id/run', run);             // POST /api/collections/:id/run
router.get('/:id/runs', getRuns);         // GET  /api/collections/:id/runs
router.put('/:id', update);
router.delete('/:id', remove);

export default router;
