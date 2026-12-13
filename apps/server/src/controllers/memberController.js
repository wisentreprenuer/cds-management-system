import {
  registerMember,
  relocateMember,
  updateMemberDetails,
  clearMember,
  waiveMemberObligations,
  updateMemberObligationStatus,
} from '../services/memberService.js';

function isValidIsoDate(dateString) {
  if (typeof dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    return false;
  }
  const parsed = new Date(`${dateString}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateString;
}

export async function registerMemberController(req, res, next) {
  try {
    const {
      stateCode,
      callUpNumber,
      fullName,
      phoneNumber,
      joinedOn,
      serviceEndDate,
      batch,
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
      fullName,
      phoneNumber,
      groupId,
      joinedOn,
      serviceEndDate,
      batch,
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

export async function updateMemberController(req, res, next) {
  try {
    const { groupId, membershipId } = req.params;
    const { stateCode, callUpNumber, fullName, phoneNumber, joinedOn, serviceEndDate, batch } =
      req.body;

    if (stateCode !== undefined && (typeof stateCode !== 'string' || !stateCode.trim())) {
      return res.status(400).json({
        status: 'error',
        message: 'State code must be a non-empty string.',
      });
    }

    if (callUpNumber !== undefined && (typeof callUpNumber !== 'string' || !callUpNumber.trim())) {
      return res.status(400).json({
        status: 'error',
        message: 'Call-up number must be a non-empty string.',
      });
    }

    if (fullName !== undefined && (typeof fullName !== 'string' || !fullName.trim())) {
      return res.status(400).json({
        status: 'error',
        message: 'Full name must be a non-empty string.',
      });
    }

    if (joinedOn !== undefined && !isValidIsoDate(joinedOn)) {
      return res.status(400).json({
        status: 'error',
        message: 'joinedOn must be a valid date in YYYY-MM-DD format.',
      });
    }

    if (
      serviceEndDate !== undefined &&
      serviceEndDate !== null &&
      !isValidIsoDate(serviceEndDate)
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'serviceEndDate must be a valid date in YYYY-MM-DD format.',
      });
    }

    if (
      stateCode === undefined &&
      callUpNumber === undefined &&
      fullName === undefined &&
      phoneNumber === undefined &&
      joinedOn === undefined &&
      serviceEndDate === undefined &&
      batch === undefined
    ) {
      return res.status(400).json({
        status: 'error',
        message: 'Provide at least one field to update.',
      });
    }

    const result = await updateMemberDetails({
      groupId,
      membershipId,
      stateCode,
      callUpNumber,
      fullName,
      phoneNumber,
      joinedOn,
      serviceEndDate,
      batch,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Member details updated successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function clearMemberController(req, res, next) {
  try {
    const { groupId, membershipId } = req.params;
    const result = await clearMember({
      groupId,
      membershipId,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Member cleared for passing out successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function waiveMemberObligationsController(req, res, next) {
  try {
    const { groupId, membershipId } = req.params;
    const { obligationIds } = req.body;

    if (!Array.isArray(obligationIds) || obligationIds.length === 0) {
      return res.status(400).json({
        status: 'error',
        message: 'obligationIds must be a non-empty array.',
      });
    }

    const result = await waiveMemberObligations({
      groupId,
      membershipId,
      obligationIds,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: `Waived ${result.waivedCount} obligation(s) successfully.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateObligationStatusController(req, res, next) {
  try {
    const { groupId, membershipId, obligationId } = req.params;
    const { status } = req.body || {};

    const result = await updateMemberObligationStatus({
      groupId,
      membershipId,
      obligationId,
      status,
      actorId: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: `Obligation status updated to ${status}.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
