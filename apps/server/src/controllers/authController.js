import { getAuthenticatedAdminContext } from '../services/authService.js';

export async function getMyGroupsController(req, res, next) {
  try {
    const context = await getAuthenticatedAdminContext(req.user.id);

    return res.status(200).json({
      status: 'success',
      message: 'Authorized CDS groups retrieved successfully.',
      data: context,
    });
  } catch (error) {
    next(error);
  }
}
