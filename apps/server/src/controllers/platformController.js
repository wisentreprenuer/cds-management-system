import {
  listAllCdsGroups,
  onboardCdsGroup,
  getPublicLookupAnalytics,
} from '../services/platformService.js';
import { getPlatformAnalytics } from '../services/platformAnalyticsService.js';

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

export async function getPublicLookupAnalyticsController(req, res, next) {
  try {
    const analytics = await getPublicLookupAnalytics();
    return res.status(200).json({
      status: 'success',
      message: 'Public lookup analytics retrieved successfully.',
      data: analytics,
    });
  } catch (error) {
    next(error);
  }
}

export async function getPlatformAnalyticsController(req, res, next) {
  try {
    const analytics = await getPlatformAnalytics();
    return res.status(200).json({
      status: 'success',
      message: 'Platform analytics retrieved successfully.',
      data: analytics,
    });
  } catch (error) {
    next(error);
  }
}

export async function createPlatformGroupController(req, res, next) {
  try {
    const { name, description, lgaId, monthlyDueAmount = 500, owner } = req.body;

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

    if (owner && owner.email) {
      const requiredOwnerFields = [
        'email',
        'password',
        'fullName',
        'stateCode',
        'callUpNumber',
        'phoneNumber',
        'joinedOn',
        'serviceEndDate',
      ];
      const missing = requiredOwnerFields.filter(
        (field) => typeof owner[field] !== 'string' || !owner[field].trim()
      );
      if (missing.length > 0) {
        return res.status(400).json({
          status: 'error',
          message: `Missing required group leader fields: ${missing.join(', ')}.`,
        });
      }
      if (owner.password.length < 6) {
        return res.status(400).json({
          status: 'error',
          message: 'Leader password must be at least 6 characters.',
        });
      }
      if (
        owner.position !== undefined &&
        (typeof owner.position !== 'string' || !owner.position.trim())
      ) {
        return res.status(400).json({
          status: 'error',
          message: 'Leader position must be a non-empty string.',
        });
      }
    }

    const group = await onboardCdsGroup({
      name,
      description,
      lgaId,
      monthlyDueAmount,
      owner,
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
