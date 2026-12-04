import { recordPayment } from '../services/paymentService.js';

export async function createPayment(req, res) {
  try {
    const {
      stateCode,
      amountReceived,
      paymentMethod,
      reference,
      notes,
      allocations = [],
    } = req.body;

    const groupId = req.params.groupId;
    const recordedBy = req.user.id;

    const payment = await recordPayment({
      groupId,
      stateCode,
      amountReceived,
      paymentMethod,
      reference,
      notes,
      recordedBy,
      allocations,
    });

    return res.status(201).json({
      status: 'success',
      message: 'Payment recorded successfully.',
      data: payment,
    });
  } catch (error) {
    console.error('Payment recording error:', error);

    // Database authorization or constraint errors.
    if (error.code === 'P0001') {
      return res.status(400).json({
        status: 'error',
        message: error.message,
      });
    }

    // Invalid request or business-rule errors.
    if (!error.code) {
      return res.status(400).json({
        status: 'error',
        message: error.message,
      });
    }

    // Unexpected database or server errors.
    return res.status(500).json({
      status: 'error',
      message: 'Unable to record payment at this time.',
    });
  }
}
