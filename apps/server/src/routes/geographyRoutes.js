import { Router } from 'express';

import {
  getStatesController,
  getLgasController,
  getGroupsController,
} from '../controllers/geographyController.js';

const router = Router();

router.get('/states', getStatesController);

router.get('/states/:stateId/lgas', getLgasController);

router.get('/lgas/:lgaId/groups', getGroupsController);

export default router;
