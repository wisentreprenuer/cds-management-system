import { getStates, getLgasByState, getGroupsByLga } from '../services/geographyService.js';

export async function getStatesController(req, res, next) {
  try {
    const states = await getStates();

    res.status(200).json({
      status: 'success',
      data: states,
    });
  } catch (error) {
    next(error);
  }
}

export async function getLgasController(req, res, next) {
  try {
    const { stateId } = req.params;

    const lgas = await getLgasByState(stateId);

    res.status(200).json({
      status: 'success',
      data: lgas,
    });
  } catch (error) {
    next(error);
  }
}

export async function getGroupsController(req, res, next) {
  try {
    const { lgaId } = req.params;

    const groups = await getGroupsByLga(lgaId);

    res.status(200).json({
      status: 'success',
      data: groups,
    });
  } catch (error) {
    next(error);
  }
}
