import { findMemberForPublicLookup } from '../services/publicMemberLookupService.js';

export async function publicMemberLookupController(req, res, next) {
  try {
    const { callUpNumber, stateCode, lastFourDigits } = req.body;

    const hasCallUpNumber =
    typeof callUpNumber === 'string' && callUpNumber.trim();

    const hasStateCode =
        typeof stateCode === 'string' && stateCode.trim();

    if (hasCallUpNumber === hasStateCode) {
        return res.status(400).json({
            status: 'error',
            message: 'Provide either a Call-up Number or a State Code.'
        });
    }

    if (
        typeof lastFourDigits !== 'string' ||
        !/^\d{4}$/.test(lastFourDigits)
    ) {
        return res.status(400).json({
            status: 'error',
            message: 'Exactly four digits are required for confirmation.'
        });
    }

    const result = await findMemberForPublicLookup({ callUpNumber, stateCode,lastFourDigits });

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
