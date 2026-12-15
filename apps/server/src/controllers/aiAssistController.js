import {
  parseBulkPayments,
  executeApprovedBulkPayments,
  runAiAssistTask,
  runAiAssistChat,
  reverseAiAssistAction,
} from '../services/aiAssistService.js';

export async function aiParseBulkPaymentController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { text, provider, paymentMethod = 'bank_transfer' } = req.body;

    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Payment text is required for parsing.',
      });
    }

    if (text.length > 5000) {
      return res.status(400).json({
        status: 'error',
        message: 'Payment text must be 5000 characters or fewer.',
      });
    }

    const preview = await parseBulkPayments({
      groupId,
      text: text.trim(),
      provider,
      paymentMethod,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Payment text parsed and validated. Review before approving execution.',
      data: preview,
    });
  } catch (error) {
    next(error);
  }
}

export async function aiExecuteBulkPaymentController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        status: 'error',
        message: 'Provide a non-empty array of approved payment items.',
      });
    }

    const result = await executeApprovedBulkPayments({
      groupId,
      items,
      recordedBy: req.user.id,
    });

    return res.status(200).json({
      status: 'success',
      message: `Bulk payment execution completed (${result.succeededCount} succeeded, ${result.failedCount} failed).`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function aiAssistRunController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { text, paymentMethod = 'bank_transfer' } = req.body;

    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Prompt text is required.',
      });
    }

    if (text.length > 8000) {
      return res.status(400).json({
        status: 'error',
        message: 'Prompt text cannot exceed 8000 characters.',
      });
    }

    const result = await runAiAssistTask({
      groupId,
      role: req.groupAdmin?.role,
      actorId: req.user.id,
      text: text.trim(),
      paymentMethod,
    });

    const actionNoun =
      result.intent === 'register_members'
        ? 'member registration(s)'
        : result.intent === 'update_dues_status'
          ? 'dues update(s)'
          : 'payment(s)';

    return res.status(200).json({
      status: 'success',
      message: `AI Assist finished: ${result.summary.executedCount} ${actionNoun} successful, ${result.summary.duplicateCount ?? 0} duplicate, ${result.summary.skippedCount} skipped, ${result.summary.failedCount} failed.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function aiAssistChatController(req, res, next) {
  try {
    const {
      messages,
      paymentMethod = 'bank_transfer',
      pendingDraft = null,
      confirmed = false,
      recentActions = [],
    } = req.body || {};
    const { groupId } = req.params;

    // Confirm mode: execute a previously previewed/drafted task set.
    const isConfirmMode =
      confirmed === true && Array.isArray(pendingDraft?.tasks) && pendingDraft.tasks.length > 0;

    if (!isConfirmMode && (!Array.isArray(messages) || messages.length === 0)) {
      return res.status(400).json({
        status: 'error',
        message: 'Provide a non-empty messages array.',
      });
    }

    if (Array.isArray(messages) && messages.length > 50) {
      return res.status(400).json({
        status: 'error',
        message: 'Chat history is too long. Start a new chat.',
      });
    }

    for (const message of messages || []) {
      if (
        !message ||
        !['user', 'assistant'].includes(message.role) ||
        typeof message.content !== 'string' ||
        !message.content.trim()
      ) {
        return res.status(400).json({
          status: 'error',
          message: 'Each chat message needs a role (user/assistant) and non-empty content.',
        });
      }
      if (message.content.length > 8000) {
        return res.status(400).json({
          status: 'error',
          message: 'Each chat message must be 8000 characters or fewer.',
        });
      }
    }

    const result = await runAiAssistChat({
      groupId,
      role: req.groupAdmin?.role,
      actorId: req.user.id,
      messages: messages || [],
      paymentMethod,
      pendingDraft: isConfirmMode || pendingDraft ? pendingDraft : null,
      confirmed: isConfirmMode,
      recentActions: Array.isArray(recentActions) ? recentActions.slice(-10) : [],
    });

    return res.status(200).json({
      status: 'success',
      message: result.reply,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function aiAssistReverseController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { intent, paymentId, stateCode } = req.body || {};

    const result = await reverseAiAssistAction({
      groupId,
      role: req.groupAdmin?.role,
      actorId: req.user.id,
      intent,
      paymentId,
      stateCode,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Action reversed successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
