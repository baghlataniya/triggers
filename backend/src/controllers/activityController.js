import { Activity } from '../models/Activity.js';
import { escapeRegExp } from '../utils/security.js';

export async function getActivities(req, res, next) {
  try {
    const { status, search, automationId, page = 1, limit = 20 } = req.query;

    const query = { userId: req.user._id };

    if (status && typeof status === 'string' && status.trim() && status !== 'all') {
      query.status = status.trim().toLowerCase();
    }

    if (automationId && typeof automationId === 'string' && automationId.trim()) {
      query.automationId = automationId.trim();
    }

    if (search && typeof search === 'string' && search.trim()) {
      const regex = new RegExp(escapeRegExp(search.trim()), 'i');
      query.$or = [
        { automationName: regex },
        { message: regex },
        { triggerSource: regex }
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [total, activities] = await Promise.all([
      Activity.countDocuments(query),
      Activity.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean({ virtuals: true })
    ]);

    res.status(200).json({
      success: true,
      data: activities,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 0
      }
    });
  } catch (error) {
    next(error);
  }
}

export async function getActivityById(req, res, next) {
  try {
    const activity = await Activity.findOne({ _id: req.params.id, userId: req.user._id });

    if (!activity) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Activity record with ID "${req.params.id}" does not exist.`
        }
      });
    }

    res.status(200).json({
      success: true,
      data: activity
    });
  } catch (error) {
    next(error);
  }
}
