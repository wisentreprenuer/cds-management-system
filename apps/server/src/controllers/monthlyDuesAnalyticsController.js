import { getMonthlyDuesAnalytics } from '../services/monthlyDuesAnalyticsService.js';

export async function getMonthlyDuesAnalyticsController(req, res) {
  try {
    const { groupId } = req.params;
    const { month, status, page, limit } = req.query;

    const analytics = await getMonthlyDuesAnalytics({
      groupId,
      month,
      status,
      page: page === undefined ? 1 : page,
      limit: limit === undefined ? 20 : limit,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Monthly dues analytics retrieved successfully.',
      data: analytics,
    });
  } catch (error) {
    console.error('Monthly dues analytics error:', error);

    if (!error.code) {
      return res.status(400).json({
        status: 'error',
        message: error.message,
      });
    }

    return res.status(500).json({
      status: 'error',
      message: 'Unable to retrieve monthly dues analytics.',
    });
  }
}
