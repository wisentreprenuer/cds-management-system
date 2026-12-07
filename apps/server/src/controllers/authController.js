import { getAuthenticatedAdminContext, requestPasswordReset } from '../services/authService.js';

export async function getMyGroupsController(req, res, next) {
  try {
    const context = await getAuthenticatedAdminContext(req.user);

    return res.status(200).json({
      status: 'success',
      message: 'Authorized CDS groups retrieved successfully.',
      data: context,
    });
  } catch (error) {
    next(error);
  }
}

export async function requestPasswordResetController(req, res, next) {
  try {
    const { email, redirectTo } = req.body || {};
    const result = await requestPasswordReset({ email, redirectTo });

    return res.status(200).json({
      status: 'success',
      message: 'Password reset link sent.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
