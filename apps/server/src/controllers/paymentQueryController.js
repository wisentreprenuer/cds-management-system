// paymentQueryController.js

import { getMemberFinancialSummary } from '../services/paymentQueryService.js';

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
