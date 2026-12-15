import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Notification } from '../models/Notification.js';
import { Execution } from '../models/Execution.js';
import { recordAuditLog } from '../models/AuditLog.js';
import { emitUserEvent } from './realtime.js';
import { dispatchActionToAgent, getOnlineAgentSocket } from './agentBridge.js';
import { evaluateSingleCondition } from './conditionEvaluator.js';
import { recordDispatchedOsTarget } from './eventProcessor.js';
import { isSensitiveAction, validateShellCommandTarget } from '../utils/security.js';
import { sendTransactionalEmail } from './emailService.js';

const ACTION_TIMEOUT_MS = 15000;
const MAX_HTTP_BODY_BYTES = 16 * 1024;
const MAX_HTTP_RESPONSE_BYTES = 32 * 1024;
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

const DESKTOP_AGENT_ACTIONS = new Set([
  'open_url',
  'open_app',
  'close_app',
  'open_folder',
  'open_file',
  'check_app_running',
  'focus_mode',
  'docker_control',
  'wait_for_port',
  'shell_command'
]);

function isPublicIpv4(address) {
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }

  const [a, b, c] = octets;
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

function isPublicIpv6(address) {
  const normalized = address.toLowerCase().split('%')[0];
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length);
    if (net.isIP(mapped) === 4) return isPublicIpv4(mapped);
    return false;
  }

  const firstWord = parseInt(normalized.split(':')[0] || '0', 16);
  return (
    firstWord >= 0x2000 &&
    firstWord <= 0x3fff &&
    !normalized.startsWith('2001:db8:') &&
    !normalized.startsWith('2001:0000:') &&
    !normalized.startsWith('2002:') &&
    !normalized.startsWith('3fff:')
  );
}

function isPublicAddress(address) {
  const version = net.isIP(address);
  if (version === 4) return isPublicIpv4(address);
  if (version === 6) return isPublicIpv6(address);
  return false;
}

async function resolvePublicAddresses(hostname) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal') ||
    normalized.endsWith('.test')
  ) {
    throw new Error('HTTP request host is not publicly routable.');
  }

  const addresses = net.isIP(normalized)
    ? [{ address: normalized, family: net.isIP(normalized) }]
    : await dns.lookup(normalized, { all: true, verbatim: true });

  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error('HTTP request host resolves to a restricted network address.');
  }

  return addresses;
}

function requestPublicUrl(url, method, body, signal) {
  return resolvePublicAddresses(url.hostname).then((addresses) => new Promise((resolve, reject) => {
    try {
      if (signal.aborted) throw new Error('Execution cancelled.');

      const transport = url.protocol === 'https:' ? https : http;
      const request = transport.request(
        url,
        {
          method,
          headers: body
            ? {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body)
              }
            : { Accept: 'application/json' },
          lookup: (hostname, options, callback) => {
            if (options?.all) {
              const filtered = options.family
                ? addresses.filter((item) => item.family === options.family)
                : addresses;
              callback(null, filtered.length > 0 ? filtered : addresses);
              return;
            }
            const address = addresses.find((item) => item.family === (options?.family || item.family)) || addresses[0];
            callback(null, address.address, address.family);
          }
        },
        (response) => {
          let receivedBytes = 0;
          response.on('data', (chunk) => {
            receivedBytes += chunk.length;
            if (receivedBytes > MAX_HTTP_RESPONSE_BYTES) {
              request.destroy(new Error('HTTP response exceeded the 32 KB limit.'));
            }
          });
          response.on('error', reject);
          response.on('end', () => {
            const statusCode = response.statusCode || 0;
            if (statusCode < 200 || statusCode >= 300) {
              reject(new Error(`HTTP request returned status ${statusCode}.`));
              return;
            }
            resolve({ statusCode });
          });
        }
      );

      const timeout = setTimeout(() => request.destroy(new Error('HTTP request timed out.')), ACTION_TIMEOUT_MS);
      const abortRequest = () => request.destroy(new Error('Execution cancelled.'));
      signal.addEventListener('abort', abortRequest, { once: true });
      request.on('error', reject);
      request.on('close', () => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abortRequest);
      });

      if (body) request.write(body);
      request.end();
    } catch (error) {
      reject(error);
    }
  }));
}

function normalizeHttpAction(action) {
  const configuration = action.configuration || {};
  const method = String(configuration.method || 'GET').toUpperCase();
  if (!HTTP_METHODS.has(method)) throw new Error('HTTP method is not allowed.');

  let url;
  try {
    url = new URL(action.target);
  } catch {
    throw new Error('HTTP request URL is invalid.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('HTTP request must use a public HTTP(S) URL without embedded credentials.');
  }

  let body = '';
  if (configuration.body) {
    if (method === 'GET' || method === 'DELETE') {
      throw new Error(`${method} requests cannot include a body.`);
    }
    if (typeof configuration.body !== 'string' || Buffer.byteLength(configuration.body) > MAX_HTTP_BODY_BYTES) {
      throw new Error('HTTP request body exceeds the 16 KB limit.');
    }
    try {
      body = JSON.stringify(JSON.parse(configuration.body));
    } catch {
      throw new Error('HTTP request body must be valid JSON.');
    }
  }

  return { url, method, body };
}

export function sleepAbortable(ms, signal) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Execution cancelled.'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Execution cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createPermanentError(message, code = 'PERMANENT_ERROR') {
  const err = new Error(message);
  err.permanent = true;
  err.code = code;
  return err;
}

function interpolateTemplate(template, context = {}) {
  if (typeof template !== 'string' || !template.includes('{{')) return template;
  return template.replace(/\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g, (_match, rawPath) => {
    const parts = String(rawPath).split('.');
    let cur = context;
    for (const part of parts) {
      if (cur === null || cur === undefined) return '';
      cur = cur[part];
    }
    return cur === null || cur === undefined ? '' : String(cur);
  });
}

async function sendEmail({ action, execution, context, signal, metaOut = null }) {
  const rawRecipients = interpolateTemplate(String(action.target || ''), context);
  const rawCc = action.configuration?.cc
    ? interpolateTemplate(
        Array.isArray(action.configuration.cc)
          ? action.configuration.cc.join(', ')
          : String(action.configuration.cc),
        context
      )
    : '';
  const rawBcc = action.configuration?.bcc
    ? interpolateTemplate(
        Array.isArray(action.configuration.bcc)
          ? action.configuration.bcc.join(', ')
          : String(action.configuration.bcc),
        context
      )
    : '';
  const subject = interpolateTemplate(String(action.label || 'TriggerX Workflow Notification'), context).trim();
  const rawBody = action.configuration?.body;
  const rawHtml = action.configuration?.html;

  const text = typeof rawBody === 'string' && rawBody.trim()
    ? interpolateTemplate(rawBody.trim(), context)
    : '';
  const html = typeof rawHtml === 'string' && rawHtml.trim()
    ? interpolateTemplate(rawHtml.trim(), context)
    : '';

  const execRootId = execution?.retriedFromExecutionId
    ? execution.retriedFromExecutionId.toString()
    : execution?._id?.toString() || '';
  const stepToken = action?._id?.toString() || String(action?.order ?? 0);
  const idempotencyKey = `triggerx-email-${execRootId}-${stepToken}`.slice(0, 256);

  if (execution?._id) {
    const lineageIds = [execution._id];
    if (execution.retriedFromExecutionId) lineageIds.push(execution.retriedFromExecutionId);
    const alreadySent = await Execution.exists({
      _id: { $in: lineageIds },
      sentEmailKeys: idempotencyKey
    });
    if (alreadySent) {
      return `Skipped duplicate email send (idempotencyKey=${idempotencyKey}, already accepted during original run).`;
    }
  }

  // Also prevent duplicate workflow_failed alerts for the same source execution
  if (execution?.sourceExecutionId && execution?.triggerType === 'workflow_failed') {
    const duplicateAlert = await Execution.exists({
      userId: execution.userId,
      automationId: execution.automationId,
      sourceExecutionId: execution.sourceExecutionId,
      sentEmailKeys: { $exists: true, $ne: [] },
      _id: { $ne: execution._id }
    });
    if (duplicateAlert) {
      return `Skipped duplicate failure alert email for source execution ${execution.sourceExecutionId}.`;
    }
  }

  const delivery = await sendTransactionalEmail({
    userId: execution?.userId || null,
    to: rawRecipients,
    cc: rawCc,
    bcc: rawBcc,
    subject,
    text,
    html,
    idempotencyKey,
    signal,
    timeoutMs: ACTION_TIMEOUT_MS,
    transientRetries: Number(action?.retryCount || 0) > 0 ? 0 : 1
  });

  if (execution?._id) {
    await Execution.updateOne(
      { _id: execution._id },
      { $addToSet: { sentEmailKeys: idempotencyKey } }
    ).catch(() => {});
  }

  if (metaOut) {
    metaOut.emailDelivery = {
      provider: delivery.provider,
      messageId: delivery.messageId,
      status: delivery.status,
      attempts: delivery.attempts,
      acceptedAt: delivery.acceptedAt,
      idempotencyKey: delivery.idempotencyKey,
      recipientCounts: delivery.recipientCounts
    };
  }

  return `Email accepted by ${delivery.provider} (id=${delivery.messageId}, to=${delivery.recipientCounts.to}, cc=${delivery.recipientCounts.cc}, bcc=${delivery.recipientCounts.bcc}).`;
}

async function enforceActionSecurity({ action, automation, execution, settings }) {
  if (settings?.permissions) {
    if (['open_app', 'close_app'].includes(action.type) && settings.permissions.processControl === false) {
      await recordAuditLog({
        userId: execution.userId,
        action: 'sensitive_action_blocked',
        category: 'security',
        outcome: 'blocked',
        summary: `Blocked "${action.type}" in "${automation.name}": Process Control permission is disabled.`
      });
      throw createPermanentError(`Permission denied: Process Control is disabled in Settings.`);
    }
    if (action.type === 'docker_control' && settings.permissions.docker === false) {
      await recordAuditLog({
        userId: execution.userId,
        action: 'sensitive_action_blocked',
        category: 'security',
        outcome: 'blocked',
        summary: `Blocked "docker_control" in "${automation.name}": Docker permission is disabled.`
      });
      throw createPermanentError(`Permission denied: Docker control is disabled in Settings.`);
    }
    if (action.type === 'shell_command' && settings.permissions.shellExecution === false) {
      await recordAuditLog({
        userId: execution.userId,
        action: 'sensitive_action_blocked',
        category: 'security',
        outcome: 'blocked',
        summary: `Blocked "shell_command" in "${automation.name}": Shell Execution permission is disabled.`
      });
      throw createPermanentError(`Permission denied: Shell command execution is disabled in Settings.`);
    }
    if (['open_folder', 'open_file'].includes(action.type) && settings.permissions.fileSystem === false) {
      throw createPermanentError(`Permission denied: File System permission is disabled in Settings.`);
    }
  }

  if (action.type === 'send_email' && settings?.permissions?.emailSending !== true) {
    await recordAuditLog({
      userId: execution.userId,
      action: 'sensitive_action_blocked',
      category: 'security',
      outcome: 'blocked',
      summary: `Blocked "send_email" in "${automation.name}": Email Sending permission is not authorized in Settings.`
    });
    throw createPermanentError(
      'Permission denied: Email Sending is disabled. Enable Email Sending in Settings -> Permissions before running automated emails.',
      'EMAIL_PERMISSION_DISABLED'
    );
  }

  if (action.type === 'shell_command') {
    const check = validateShellCommandTarget(action.target);
    if (!check.valid) {
      await recordAuditLog({
        userId: execution.userId,
        action: 'sensitive_action_blocked',
        category: 'security',
        outcome: 'blocked',
        summary: `Blocked unsafe shell command in "${automation.name}": ${check.reason}`
      });
      throw createPermanentError(check.reason);
    }
  }

  if (isSensitiveAction(action) && !action.consentGranted) {
    await recordAuditLog({
      userId: execution.userId,
      action: 'sensitive_action_blocked',
      category: 'security',
      outcome: 'blocked',
      summary: `Blocked sensitive action "${action.type}" in "${automation.name}": explicit user consent not granted.`
    });
    throw createPermanentError(
      `Action "${action.type}" requires explicit user consent before execution. Edit the automation to approve this step.`
    );
  }
}

export async function executeAction({ action, automation, execution, signal, settings, context, metaOut = null }) {
  await enforceActionSecurity({ action, automation, execution, settings });

  switch (action.type) {
    case 'show_notification': {
      const title = action.label || automation.name;
      const message = action.target;
      const notification = await Notification.create({
        userId: execution.userId,
        automationId: automation._id,
        executionId: execution._id,
        title,
        message
      });
      emitUserEvent(execution.userId, 'notification.created', notification);

      const onlineAgent = getOnlineAgentSocket(
        execution.userId,
        execution.deviceId || automation.deviceId || null
      );
      if (onlineAgent) {
        const outcome = await dispatchActionToAgent({
          userId: execution.userId,
          preferredDeviceId: onlineAgent.deviceId,
          action: {
            _id: action._id,
            type: 'show_notification',
            target: message,
            label: title,
            configuration: action.configuration || {},
            consentGranted: false
          },
          automation,
          execution,
          signal,
          timeoutMs: 15_000
        });
        if (metaOut && outcome?.data) {
          Object.assign(metaOut, outcome.data);
        }
        return `In-app notification ${notification._id} saved and confirmed by OS agent (${outcome.result}).`;
      }

      return `In-app notification ${notification._id} saved.`;
    }
    case 'send_email':
      return sendEmail({ action, execution, context, signal, metaOut });
    case 'http_request': {
      const { url, method, body } = normalizeHttpAction(action);
      const response = await requestPublicUrl(url, method, body, signal);
      return `HTTP request completed with status ${response.statusCode}.`;
    }
    case 'delay': {
      const ms = Math.min(300_000, Math.max(0, Number(action.target) || Number(action.delayMs) || 1000));
      await sleepAbortable(ms, signal);
      return `Waited ${ms}ms.`;
    }
    case 'if_condition': {
      const cond = action.configuration?.condition || action.condition;
      const passed = evaluateSingleCondition(cond, context);
      const branchActions = passed
        ? (Array.isArray(action.configuration?.thenActions) ? action.configuration.thenActions : [])
        : (Array.isArray(action.configuration?.elseActions) ? action.configuration.elseActions : []);

      const branchSummaries = [];
      for (const subAction of branchActions) {
        const subMeta = {};
        const subOutcome = await executeAction({
          action: subAction,
          automation,
          execution,
          signal,
          settings,
          context,
          metaOut: subMeta
        });
        branchSummaries.push(`${subAction.type}: ${subOutcome}`);
      }
      const branchName = passed ? 'THEN' : 'ELSE';
      return branchSummaries.length > 0
        ? `Condition evaluated to ${passed} (${branchName} branch: ${branchSummaries.join(' | ')}).`
        : `Condition evaluated to ${passed} (${branchName} branch empty).`;
    }
    default: {
      if (DESKTOP_AGENT_ACTIONS.has(action.type)) {
        const timeoutMs = action.type === 'wait_for_port' || action.type === 'docker_control' ? 60_000 : 30_000;
        recordDispatchedOsTarget({
          userId: execution.userId,
          deviceId: execution.deviceId || automation.deviceId || '',
          actionType: action.type,
          target: action.target,
          executionId: execution._id,
          automationId: automation._id,
          chainDepth: execution.triggerChainDepth || 0
        });
        const outcome = await dispatchActionToAgent({
          userId: execution.userId,
          preferredDeviceId: execution.deviceId || automation.deviceId || null,
          action,
          automation,
          execution,
          signal,
          timeoutMs
        });
        if (metaOut && outcome?.data) {
          Object.assign(metaOut, outcome.data);
        }
        return outcome.result;
      }
      throw new Error(`Action "${action.type}" is not supported.`);
    }
  }
}
