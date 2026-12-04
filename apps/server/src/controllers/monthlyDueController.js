import {
  getMonthlyDueConfig,
  addMonthlyDueRate,
  generateMonthlyObligationsForMonth,
} from '../services/monthlyDueService.js';

export async function getMonthlyDueConfigController(req, res, next) {
  try {
    const { groupId } = req.params;
    const config = await getMonthlyDueConfig(groupId);

    return res.status(200).json({
      status: 'success',
      message: 'Monthly dues configuration retrieved successfully.',
      data: config,
    });
  } catch (error) {
    next(error);
  }
}

export async function addMonthlyDueRateController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { amount, effectiveMonth } = req.body;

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

    if (typeof effectiveMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(effectiveMonth)) {
      return res.status(400).json({
        status: 'error',
        message: 'effectiveMonth must use the YYYY-MM format.',
      });
    }

    const result = await addMonthlyDueRate({
      groupId,
      amount,
      effectiveMonth,
      actorId: req.user.id,
    });

    return res.status(201).json({
      status: 'success',
      message: 'Monthly dues rate scheduled successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function generateMonthlyObligationsController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { month } = req.body;

    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({
        status: 'error',
        message: 'month must use the YYYY-MM format.',
      });
    }

    const result = await generateMonthlyObligationsForMonth({
      groupId,
      month,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Monthly obligations generated successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
