import { listAllCdsGroups, onboardCdsGroup } from '../services/platformService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getPlatformGroupsController(req, res, next) {
  try {
    const groups = await listAllCdsGroups();
    return res.status(200).json({
      status: 'success',
      message: 'All CDS groups retrieved successfully.',
      data: groups,
    });
  } catch (error) {
    next(error);
  }
}

export async function createPlatformGroupController(req, res, next) {
  try {
    const { name, description, lgaId, monthlyDueAmount = 500 } = req.body;

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'CDS group name is required.',
      });
    }

    if (!lgaId || !UUID_REGEX.test(lgaId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid lgaId UUID is required.',
      });
    }

    const group = await onboardCdsGroup({
      name,
      description,
      lgaId,
      monthlyDueAmount,
      actorId: req.user.id,
    });

    return res.status(201).json({
      status: 'success',
      message: 'CDS group onboarded successfully.',
      data: group,
    });
  } catch (error) {
    next(error);
  }
}
