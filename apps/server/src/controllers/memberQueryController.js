// memberQueryController.js

import {
  getGroupMembers,
  getGroupMemberDetails,
  getClearanceMembers,
} from '../services/memberQueryService.js';

const allowedStatuses = [
  'active',
  'inactive',
  'completed',
  'withdrawn',
  'relocated',
  'cleared',
  'not_cleared',
];

export async function getGroupMembersController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { page = '1', limit = '20', status, search, batch } = req.query;

    const parsedPage = Number(page);
    const parsedLimit = Number(limit);

    // Validate pagination
    if (
      !Number.isInteger(parsedPage) ||
      parsedPage < 1 ||
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > 100
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'Page must be a positive integer and limit must be between 1 and 100.',
      });
    }

    // Validate membership status
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid membership status.',
        allowedStatuses,
      });
    }

    // Validate batch filter
    const allowedBatches = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'unassigned'];
    if (batch !== undefined && !allowedBatches.includes(batch)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid batch filter.',
        allowedBatches,
      });
    }

    // Validate search
    if (search !== undefined && (typeof search !== 'string' || search.trim().length > 100)) {
      return res.status(400).json({
        status: 'error',
        message: 'Search must be a string containing at most 100 characters.',
      });
    }

    const result = await getGroupMembers({
      groupId,
      page: parsedPage,
      limit: parsedLimit,
      status,
      search: search?.trim(),
      batch,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Group members retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getGroupMemberDetailsController(req, res, next) {
  try {
    const { groupId, membershipId } = req.params;

    const member = await getGroupMemberDetails({ groupId, membershipId });

    return res.status(200).json({
      status: 'success',
      message: 'Member details retrieved successfully.',
      data: member,
    });
  } catch (error) {
    next(error);
  }
}

export async function getClearanceMembersController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { filter = 'all' } = req.query;
    const allowedFilters = ['all', 'upcoming', 'passed_out', 'cleared', 'not_cleared'];
    if (!allowedFilters.includes(filter)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid clearance filter.',
      });
    }

    const result = await getClearanceMembers({ groupId, filter });
    return res.status(200).json({
      status: 'success',
      message: 'Clearance members retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
