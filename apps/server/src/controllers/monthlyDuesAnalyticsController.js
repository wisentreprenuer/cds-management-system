import {
  getMonthlyDuesAnalytics,
  getGroupDashboardSummary,
  getMonthlyDuesPerformance,
  getMonthlyDefaulters,
} from '../services/monthlyDuesAnalyticsService.js';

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

export async function getMonthlyDefaultersController(req, res) {
  try {
    const { groupId } = req.params;
    const { month } = req.query;

    const defaulters = await getMonthlyDefaulters({ groupId, month });

    return res.status(200).json({
      status: 'success',
      message: 'Monthly defaulters retrieved successfully.',
      data: defaulters,
    });
  } catch (error) {
    console.error('Monthly defaulters error:', error);

    if (!error.code) {
      return res.status(error.statusCode || 400).json({
        status: 'error',
        message: error.message,
      });
    }

    return res.status(500).json({
      status: 'error',
      message: 'Unable to retrieve monthly defaulters.',
    });
  }
}

export async function getGroupDashboardSummaryController(req, res, next) {
  try {
    const { groupId } = req.params;
    const { month } = req.query;

    const summary = await getGroupDashboardSummary({ groupId, month });

    return res.status(200).json({
      status: 'success',
      message: 'Group dashboard summary retrieved successfully.',
      data: summary,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMonthlyDuesPerformanceController(req, res, next) {
  try {
    const { groupId } = req.params;
    const performance = await getMonthlyDuesPerformance({ groupId });

    return res.status(200).json({
      status: 'success',
      message: 'Monthly dues performance retrieved successfully.',
      data: performance,
    });
  } catch (error) {
    next(error);
  }
}
