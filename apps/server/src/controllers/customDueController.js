// customDueController.js

import {
  createCustomDue,
  getCustomDuesSummary,
  getCustomDueDetails,
} from '../services/customDueService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createCustomDueController(req, res, next) {
  try {
    const { name, description, amount, dueDate, membershipIds } = req.body;

    const groupId = req.params.groupId;
    const createdBy = req.user.id;

    // Validate due name.
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Due name is required.',
      });
    }

    // Validate amount.
    if (
      amount === undefined ||
      amount === null ||
      !Number.isFinite(Number(amount)) ||
      Number(amount) <= 0
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid amount greater than zero is required.',
      });
    }

    // Validate membership IDs when supplied.
    if (
      membershipIds !== undefined &&
      membershipIds !== null &&
      (!Array.isArray(membershipIds) ||
        membershipIds.length === 0 ||
        !membershipIds.every((id) => typeof id === 'string' && UUID_REGEX.test(id)))
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'Membership IDs must be a non-empty array of valid UUIDs.',
      });
    }

    const result = await createCustomDue({
      groupId,
      name,
      description,
      amount,
      dueDate,
      membershipIds,
      createdBy,
    });

    return res.status(201).json({
      status: 'success',
      message: 'Custom due created successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getCustomDuesController(req, res, next) {
  try {
    const { groupId } = req.params;

    const dues = await getCustomDuesSummary(groupId);

    return res.status(200).json({
      status: 'success',
      message: 'Custom dues retrieved successfully.',
      data: dues,
    });
  } catch (error) {
    next(error);
  }
}

export async function getCustomDueDetailsController(req, res, next) {
  try {
    const { groupId, dueId } = req.params;

    if (!UUID_REGEX.test(dueId)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid custom due ID is required.',
      });
    }

    const details = await getCustomDueDetails({ groupId, dueId });

    return res.status(200).json({
      status: 'success',
      message: 'Custom due details retrieved successfully.',
      data: details,
    });
  } catch (error) {
    next(error);
  }
}
