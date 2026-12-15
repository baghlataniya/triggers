import { ActivityObservation } from '../models/ActivityObservation.js';
import { Automation } from '../models/Automation.js';
import { PatternRecommendation } from '../models/PatternRecommendation.js';
import { recordAuditLog } from '../models/AuditLog.js';
import { analyzeAndGetRecommendations, recordActivityObservation } from '../services/patternService.js';
import { syncAutomationSchedules } from '../services/scheduler.js';
import { isSensitiveAction } from '../utils/security.js';
import { notifyAgentsSyncRequired } from '../services/agentBridge.js';
import { emitUserEvent } from '../services/realtime.js';

export async function getRecommendations(req, res, next) {
  try {
    const result = await analyzeAndGetRecommendations(req.user._id, {
      windowMinutes: req.query.windowMinutes,
      minOccurrences: req.query.minOccurrences
    });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return next(error);
  }
}

export async function logObservation(req, res, next) {
  try {
    const { eventType = 'app_opened', appName = '', category = 'General', deviceId = '' } = req.body || {};
    const saved = await recordActivityObservation({
      userId: req.user._id,
      deviceId: req.agentDevice?.deviceId || deviceId,
      eventType,
      appName,
      category
    });
    return res.status(201).json({ success: true, data: { recorded: Boolean(saved), observation: saved } });
  } catch (error) {
    return next(error);
  }
}

export async function acceptRecommendation(req, res, next) {
  try {
    const rec = await PatternRecommendation.findOne({ _id: req.params.id, userId: req.user._id });
    if (!rec) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Recommendation was not found.' }
      });
    }

    const actions = (rec.proposedAutomation?.actions || []).map((act, idx) => {
      const sensitive = isSensitiveAction(act);
      return {
        ...act,
        order: typeof act.order === 'number' ? act.order : idx,
        requiresConsent: sensitive,
        consentGranted: sensitive ? Boolean(req.body?.approveSensitiveActions || act.consentGranted) : false
      };
    });

    const automation = new Automation({
      ...rec.proposedAutomation,
      actions,
      userId: req.user._id
    });
    await automation.validate();
    const saved = await automation.save();

    rec.status = 'accepted';
    await rec.save();
    syncAutomationSchedules().catch(() => {});
    const uid = req.user._id.toString();
    notifyAgentsSyncRequired(uid, 'all');
    emitUserEvent(uid, 'automation.synced', { action: 'created', automationId: saved._id.toString() });
    emitUserEvent(uid, 'recommendations.synced', { action: 'accepted', recommendationId: rec._id.toString() });

    await recordAuditLog({
      userId: req.user._id,
      action: 'pattern_recommendation_accepted',
      category: 'privacy',
      outcome: 'allowed',
      summary: `Accepted recommended automation "${saved.name}" from observed pattern "${rec.title}".`
    });

    return res.status(201).json({ success: true, data: { recommendation: rec, automation: saved } });
  } catch (error) {
    return next(error);
  }
}

export async function dismissRecommendation(req, res, next) {
  try {
    const rec = await PatternRecommendation.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: { status: 'dismissed' } },
      { new: true }
    );
    if (!rec) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Recommendation was not found.' }
      });
    }
    const uid = req.user._id.toString();
    notifyAgentsSyncRequired(uid, 'recommendations');
    emitUserEvent(uid, 'recommendations.synced', { action: 'dismissed', recommendationId: rec._id.toString() });
    return res.status(200).json({ success: true, data: rec });
  } catch (error) {
    return next(error);
  }
}

export async function clearPatternHistory(req, res, next) {
  try {
    const [obsRes, recRes] = await Promise.all([
      ActivityObservation.deleteMany({ userId: req.user._id }),
      PatternRecommendation.deleteMany({ userId: req.user._id, status: 'pending' })
    ]);
    const uid = req.user._id.toString();
    notifyAgentsSyncRequired(uid, 'recommendations');
    emitUserEvent(uid, 'recommendations.synced', { action: 'cleared' });

    await recordAuditLog({
      userId: req.user._id,
      action: 'tracking_cleared',
      category: 'privacy',
      outcome: 'allowed',
      summary: `Cleared ${obsRes.deletedCount} activity observation(s) and ${recRes.deletedCount} pending suggestion(s).`
    });

    return res.status(200).json({
      success: true,
      data: {
        deletedObservations: obsRes.deletedCount,
        deletedRecommendations: recRes.deletedCount
      }
    });
  } catch (error) {
    return next(error);
  }
}
