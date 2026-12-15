// paymentQueryController.js

import {
  getMemberFinancialSummary,
  getGroupPayments,
  getPaymentDetails,
} from '../services/paymentQueryService.js';

export async function getFinancialSummary(req, res) {
  try {
    const { groupId, stateCode } = req.params;

    const summary = await getMemberFinancialSummary({
      groupId,
      stateCode,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Member financial summary retrieved successfully.',
      data: summary,
    });
  } catch (error) {
    console.error('Financial summary error:', error);

    if (
      error.message === 'Corp Member not found.' ||
      error.message === 'Member does not belong to this CDS group.'
    ) {
      return res.status(404).json({
        status: 'error',
        message: error.message,
      });
    }

    if (!error.code) {
      return res.status(400).json({
        status: 'error',
        message: error.message,
      });
    }

    return res.status(500).json({
      status: 'error',
      message: 'Unable to retrieve financial summary.',
    });
  }
}

export async function getGroupPaymentsController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { page = '1', limit = '20', stateCode, hasUnappliedCredit, search, paymentMethod } = req.query;

    const parsedPage = Number(page);
    const parsedLimit = Number(limit);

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

    const result = await getGroupPayments({
      groupId,
      page: parsedPage,
      limit: parsedLimit,
      stateCode,
      hasUnappliedCredit: hasUnappliedCredit === 'true',
      search: search || '',
      paymentMethod: paymentMethod || '',
    });

    return res.status(200).json({
      status: 'success',
      message: 'Group payments retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getPaymentDetailsController(req, res, next) {
  try {
    const { groupId, paymentId } = req.params;
    const result = await getPaymentDetails({ groupId, paymentId });

    return res.status(200).json({
      status: 'success',
      message: 'Payment details retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
