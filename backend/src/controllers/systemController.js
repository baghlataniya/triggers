import dns from 'node:dns/promises';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { AuditLog, recordAuditLog } from '../models/AuditLog.js';
import { ContactMessage } from '../models/ContactMessage.js';
import { UserSettings } from '../models/UserSettings.js';
import { emergencyStopForUser, setGlobalPauseForUser } from '../services/executionEngine.js';
import { getAiProviderStatus } from '../services/aiService.js';
import { getEmailProviderStatus, sendTransactionalEmail } from '../services/emailService.js';
import { getWebPushConfig } from '../services/webPush.js';
import { isValidHttpUrl } from '../utils/security.js';

function isPrivateOrReservedIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (v === 6) {
    const low = ip.toLowerCase();
    return low === '::1' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('::ffff:');
  }
  return true;
}

async function assertPublicIcsUrl(rawUrl) {
  if (!isValidHttpUrl(rawUrl)) {
    throw new Error('Calendar ICS URL must be a valid HTTP(S) URL.');
  }
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    throw new Error('Calendar ICS host cannot point to a private or loopback address.');
  }
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true, verbatim: true });
  if (!addrs.length || addrs.some((a) => isPrivateOrReservedIp(a.address))) {
    throw new Error('Calendar ICS host resolves to a restricted private IP address.');
  }
}

export async function submitContactInquiry(req, res, next) {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();

    if (!name || name.length > 120) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_NAME', message: 'Please enter a valid name (1-120 characters).' }
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_EMAIL', message: 'Please provide a valid email address.' }
      });
    }
    if (!subject || subject.length > 200) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_SUBJECT', message: 'Please enter a subject (1-200 characters).' }
      });
    }
    if (!message || message.length > 4000) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_MESSAGE', message: 'Please enter your message (1-4000 characters).' }
      });
    }

    const saved = await ContactMessage.create({ name, email, subject, message });
    return res.status(201).json({
      success: true,
      data: {
        id: saved._id.toString(),
        receivedAt: saved.createdAt
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function getIntegrationsStatus(req, res) {
  const email = getEmailProviderStatus();
  const push = getWebPushConfig();
  const ai = getAiProviderStatus();

  return res.status(200).json({
    success: true,
    data: {
      email,
      push: {
        configured: Boolean(push.configured)
      },
      ai
    }
  });
}

export async function sendTestEmail(req, res, next) {
  try {
    const settings = await UserSettings.getForUser(req.user);
    if (settings?.permissions?.emailSending !== true) {
      await recordAuditLog({
        userId: req.user._id,
        action: 'test_email_blocked',
        category: 'security',
        outcome: 'blocked',
        summary: 'Blocked test email: explicit Email Sending authorization is disabled in Settings.'
      });
      return res.status(403).json({
        success: false,
        error: {
          code: 'EMAIL_PERMISSION_DISABLED',
          message: 'Enable Email Sending permission in Settings -> Security & Permissions before sending emails.'
        }
      });
    }

    const to = req.body?.to || req.user?.email || settings?.userEmail || '';
    const cc = req.body?.cc || [];
    const bcc = req.body?.bcc || [];
    const rawSubject = String(req.body?.subject || 'TriggerX Test Email').trim();
    const rawText = typeof req.body?.text === 'string' && req.body.text.trim()
      ? req.body.text
      : `Hello ${req.user?.fullName || 'User'}, this test email confirms TriggerX outbound email delivery is active (${new Date().toISOString()}).`;
    const rawHtml = typeof req.body?.html === 'string' ? req.body.html : '';

    const delivery = await sendTransactionalEmail({
      userId: req.user._id,
      to,
      cc,
      bcc,
      subject: rawSubject,
      text: rawText,
      html: rawHtml,
      idempotencyKey: `triggerx-test-${req.user._id}-${randomUUID()}`,
      transientRetries: 1
    });

    await recordAuditLog({
      userId: req.user._id,
      action: 'test_email_sent',
      category: 'execution',
      outcome: 'allowed',
      summary: `Sent test email via ${delivery.provider} (${delivery.recipientCounts.to} To, ${delivery.recipientCounts.cc} CC, ${delivery.recipientCounts.bcc} BCC; id=${delivery.messageId}).`,
      details: {
        provider: delivery.provider,
        messageId: delivery.messageId,
        recipientCounts: delivery.recipientCounts
      }
    });

    return res.status(200).json({
      success: true,
      data: delivery
    });
  } catch (error) {
    if (error?.code?.startsWith('EMAIL_') || error?.code?.startsWith('INVALID_EMAIL_')) {
      await recordAuditLog({
        userId: req.user._id,
        action: 'test_email_failed',
        category: 'execution',
        outcome: 'failed',
        summary: `Test email delivery failed (${error.code}): ${error.message}`.slice(0, 400)
      }).catch(() => {});

      const httpStatus = Number(error.statusCode) >= 400 && Number(error.statusCode) < 600
        ? Number(error.statusCode)
        : 502;
      return res.status(httpStatus).json({
        success: false,
        error: {
          code: error.code,
          message: error.message
        }
      });
    }
    return next(error);
  }
}

export async function emergencyStop(req, res, next) {
  try {
    const result = await emergencyStopForUser(req.user._id);
    return res.status(200).json({
      success: true,
      message: 'Emergency Stop activated. All active workflows cancelled and automations paused.',
      data: result
    });
  } catch (error) {
    return next(error);
  }
}

export async function setGlobalPause(req, res, next) {
  try {
    const paused = Boolean(req.body?.paused);
    const settings = await setGlobalPauseForUser(req.user._id, paused);
    return res.status(200).json({
      success: true,
      data: { globalPaused: settings.globalPaused }
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAuditLogs(req, res, next) {
  try {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const logs = await AuditLog.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(limit);
    return res.status(200).json({ success: true, data: logs });
  } catch (error) {
    return next(error);
  }
}

function parseIcsDate(raw) {
  const cleaned = String(raw || '').trim();
  const match = cleaned.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (match) {
    const [, y, mo, d, h, mi, s, z] = match;
    return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${z ? 'Z' : ''}`);
  }
  const parsed = new Date(cleaned);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseIcsFeed(icsText) {
  const events = [];
  const blocks = String(icsText || '').split(/BEGIN:VEVENT/i).slice(1);
  for (const block of blocks) {
    const body = block.split(/END:VEVENT/i)[0] || '';
    const unfolded = body.replace(/\r?\n[ \t]/g, '');
    const getField = (name) => {
      const m = unfolded.match(new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'im'));
      return m ? m[1].trim() : '';
    };
    const title = getField('SUMMARY') || 'Scheduled Event';
    const startTime = parseIcsDate(getField('DTSTART'));
    if (!startTime) continue;
    const endTime = parseIcsDate(getField('DTEND'));
    const description = getField('DESCRIPTION');
    const location = getField('LOCATION');
    const combined = `${location} ${description}`;
    const urlMatch = combined.match(/https?:\/\/[^\s\\]+/i);
    const meetingUrl = urlMatch && isValidHttpUrl(urlMatch[0]) ? urlMatch[0] : '';
    const tags = [];
    if (/interview/i.test(title) || /#interview/i.test(description)) tags.push('interview');
    if (/meet\.google|zoom\.us|teams\.microsoft/i.test(meetingUrl)) tags.push('meeting');

    events.push({
      id: getField('UID') || randomUUID(),
      title: title.slice(0, 200),
      startTime,
      endTime,
      meetingUrl,
      tags,
      notesUrl: ''
    });
  }
  return events;
}

export async function getCalendarState(req, res, next) {
  try {
    const settings = await UserSettings.getForUser(req.user);
    return res.status(200).json({
      success: true,
      data: {
        calendarIcsUrl: settings.calendarIcsUrl || '',
        events: settings.calendarEvents || []
      }
    });
  } catch (error) {
    return next(error);
  }
}

export async function addCalendarEvent(req, res, next) {
  try {
    const { title, startTime, endTime, meetingUrl = '', notesUrl = '', tags = [] } = req.body || {};
    const start = new Date(startTime);
    if (!title || Number.isNaN(start.getTime())) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_EVENT', message: 'Event title and valid startTime are required.' }
      });
    }
    if (meetingUrl && !isValidHttpUrl(meetingUrl)) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_URL', message: 'Meeting URL must be a valid HTTP(S) URL.' }
      });
    }

    const settings = await UserSettings.getForUser(req.user);
    const event = {
      id: randomUUID(),
      title: String(title).trim().slice(0, 200),
      startTime: start,
      endTime: endTime ? new Date(endTime) : null,
      meetingUrl: meetingUrl.trim(),
      notesUrl: notesUrl.trim(),
      tags: Array.isArray(tags) ? tags.map((t) => String(t).trim()).filter(Boolean) : []
    };

    settings.calendarEvents.push(event);
    await settings.save();

    return res.status(201).json({ success: true, data: event });
  } catch (error) {
    return next(error);
  }
}

export async function deleteCalendarEvent(req, res, next) {
  try {
    const settings = await UserSettings.getForUser(req.user);
    settings.calendarEvents = settings.calendarEvents.filter((e) => e.id !== req.params.eventId);
    await settings.save();
    return res.status(200).json({ success: true, data: { deleted: req.params.eventId } });
  } catch (error) {
    return next(error);
  }
}

export async function importIcsCalendar(req, res, next) {
  try {
    const { icsText = '', calendarIcsUrl = '' } = req.body || {};
    let content = typeof icsText === 'string' ? icsText : '';

    if (!content && calendarIcsUrl) {
      try {
        await assertPublicIcsUrl(calendarIcsUrl);
      } catch (err) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_URL', message: err.message }
        });
      }
      const resp = await fetch(calendarIcsUrl, { signal: AbortSignal.timeout(10000) });
      if (!resp.ok) {
        return res.status(502).json({
          success: false,
          error: { code: 'ICS_FETCH_FAILED', message: `Calendar feed returned HTTP ${resp.status}.` }
        });
      }
      content = await resp.text();
    }

    const parsedEvents = parseIcsFeed(content);
    const settings = await UserSettings.getForUser(req.user);
    if (calendarIcsUrl) settings.calendarIcsUrl = calendarIcsUrl;

    const existingIds = new Set(settings.calendarEvents.map((e) => e.id));
    for (const ev of parsedEvents) {
      if (!existingIds.has(ev.id)) {
        settings.calendarEvents.push(ev);
      }
    }
    await settings.save();

    await recordAuditLog({
      userId: req.user._id,
      action: 'calendar_imported',
      category: 'sync',
      outcome: 'allowed',
      summary: `Imported ${parsedEvents.length} calendar event(s).`
    });

    return res.status(200).json({
      success: true,
      data: { importedCount: parsedEvents.length, events: settings.calendarEvents }
    });
  } catch (error) {
    return next(error);
  }
}
