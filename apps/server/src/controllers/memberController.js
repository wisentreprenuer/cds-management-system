import { registerMember, relocateMember } from '../services/memberService.js';

export async function registerMemberController(req, res, next) {
  try {
    const {
      stateCode,
      callUpNumber,
      registrationNumber,
      fullName,
      phoneNumber,
      joinedOn,
      serviceEndDate,
    } = req.body;

    const groupId = req.params.groupId;

    // Validate required request fields.
    const requiredFields = {
      stateCode,
      callUpNumber,
      fullName,
      phoneNumber,
      joinedOn,
      serviceEndDate,
      groupId,
    };

    const missingFields = Object.entries(requiredFields)
      .filter(([, value]) => typeof value !== 'string' || !value.trim())
      .map(([field]) => field);

    if (missingFields.length > 0) {
      return res.status(400).json({
        status: 'error',
        message: 'Some required fields are missing.',
        missingFields,
      });
    }

    const result = await registerMember({
      stateCode,
      callUpNumber,
      registrationNumber,
      fullName,
      phoneNumber,
      groupId,
      joinedOn,
      serviceEndDate,
    });

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

// Mark Member as Relocated
export async function markMemberRelocatedController(req, res, next) {
  try {
    const { groupId, membershipId } = req.params;
    const { relocationDate } = req.body;

    // Validate the date format and ensure it is a real calendar date.
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;

    if (typeof relocationDate !== 'string' || !datePattern.test(relocationDate)) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid relocationDate in YYYY-MM-DD format is required.',
      });
    }

    const parsedDate = new Date(`${relocationDate}T00:00:00.000Z`);

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== relocationDate
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'The relocationDate is not a valid calendar date.',
      });
    }

    const result = await relocateMember({
      groupId,
      membershipId,
      relocationDate,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Member successfully marked as relocated.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
