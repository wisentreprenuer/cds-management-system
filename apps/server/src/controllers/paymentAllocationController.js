import { allocatePaymentCredit } from '../services/paymentAllocationService.js';

export async function createPaymentAllocation(req, res) {
  try {
    const { obligationId, amount } = req.body;

    const paymentId = req.params.paymentId;
    const groupId = req.params.groupId;
    const recordedBy = req.user.id;

    const allocation = await allocatePaymentCredit({
      groupId,
      paymentId,
      obligationId,
      amount,
      recordedBy,
    });

    return res.status(201).json({
      status: 'success',
      message: 'Payment credit allocated successfully.',
      data: allocation,
    });
  } catch (error) {
    console.error('Payment allocation error:', error);

    if (!error.code) {
      return res.status(400).json({
        status: 'error',
        message: error.message,
      });
    }

    if (error.code === 'P0001') {
      return res.status(400).json({
        status: 'error',
        message: error.message,
      });
    }

    if (error.code === '23505') {
      return res.status(409).json({
        status: 'error',
        message: 'This payment already has an allocation for that obligation.',
      });
    }

    return res.status(500).json({
      status: 'error',
      message: 'Unable to allocate payment credit at this time.',
    });
  }
}
