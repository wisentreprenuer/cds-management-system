import { findMemberForPublicLookup } from '../services/publicMemberLookupService.js';

export async function publicMemberLookupController(req, res, next) {
  try {
    const { stateCode, lastFourDigits } = req.body;

    if (typeof stateCode !== 'string' || !stateCode.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'State Code is required.',
      });
    }

    if (typeof lastFourDigits !== 'string' || !/^\d{4}$/.test(lastFourDigits)) {
      return res.status(400).json({
        status: 'error',
        message: 'Exactly four digits are required for confirmation.',
      });
    }

    const result = await findMemberForPublicLookup({ stateCode, lastFourDigits });

    return res.status(200).json({
      status: 'success',
      message: 'Member financial information retrieved successfully.',
      data: result,
    });
  } catch (error) {
    if (
      error.message === 'Corp Member not found.' ||
      error.message === 'No CDS membership found for this member.' ||
      error.message === 'Invalid Call-up Number confirmation.'
    ) {
      return res.status(404).json({
        status: 'error',
        message: error.message,
      });
    }

    next(error);
  }
}
