import nodemailer from 'nodemailer';

const EMAIL_ADDRESS_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_RECIPIENTS_PER_FIELD = 10;
const MAX_TOTAL_RECIPIENTS = 20;

const userSendTimestamps = new Map(); // userId -> number[]

function createEmailError(message, code = 'EMAIL_ERROR', { permanent = false, statusCode = 500, retryAfterMs = 0 } = {}) {
  const err = new Error(message);
  err.code = code;
  err.permanent = permanent;
  err.statusCode = statusCode;
  if (retryAfterMs > 0) err.retryAfterMs = retryAfterMs;
  return err;
}

export function isValidEmailAddress(value) {
  const clean = String(value || '').trim();
  if (!clean || clean.length > 254 || /[\r\n\0]/.test(clean)) return false;
  return EMAIL_ADDRESS_REGEX.test(clean);
}

export function isValidSenderAddress(rawFrom) {
  const clean = String(rawFrom || '').trim();
  if (!clean || clean.length > 256 || /[\r\n\0]/.test(clean)) return false;
  if (EMAIL_ADDRESS_REGEX.test(clean)) return true;
  const angleMatch = clean.match(/^[^<>]{1,120}<\s*([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)\s*>$/);
  return Boolean(angleMatch);
}

export function parseSenderAddress(rawFrom) {
  const clean = String(rawFrom || '').trim();
  const angleMatch = clean.match(/^([^<>]{1,120})<\s*([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)\s*>$/);
  if (angleMatch) {
    return { name: angleMatch[1].trim(), email: angleMatch[2].trim(), raw: clean };
  }
  return { name: '', email: clean, raw: clean };
}

export function maskEmailAddress(raw) {
  const { email } = parseSenderAddress(raw);
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return '';
  const visibleLocal = local.length <= 2 ? `${local[0]}*` : `${local.slice(0, 2)}***`;
  return `${visibleLocal}@${domain}`;
}

export function containsTemplateToken(value) {
  return /\{\{\s*[A-Za-z0-9_.]+\s*\}\}/.test(String(value || ''));
}

export function parseRecipientList(rawValue) {
  const rawList = Array.isArray(rawValue)
    ? rawValue
    : String(rawValue || '').split(/[,;]/);
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

export function validateTemplateOrEmailList(rawValue, { required = false, maxCount = MAX_RECIPIENTS_PER_FIELD } = {}) {
  const entries = parseRecipientList(rawValue);
  if (entries.length === 0) {
    return required ? { valid: false, reason: 'At least one recipient email address is required.' } : { valid: true };
  }
  if (entries.length > maxCount) {
    return { valid: false, reason: `Provide at most ${maxCount} recipient email addresses per field.` };
  }
  for (const entry of entries) {
    if (containsTemplateToken(entry)) continue;
    if (!isValidEmailAddress(entry)) {
      return { valid: false, reason: `Invalid email address: "${entry}".` };
    }
  }
  return { valid: true };
}

export function validateResolvedRecipients({ to, cc = [], bcc = [] }) {
  const toList = parseRecipientList(to);
  const ccList = parseRecipientList(cc);
  const bccList = parseRecipientList(bcc);

  if (toList.length === 0 || toList.length > MAX_RECIPIENTS_PER_FIELD) {
    throw createEmailError(
      `Email requires between 1 and ${MAX_RECIPIENTS_PER_FIELD} valid "To" recipient addresses.`,
      'INVALID_EMAIL_RECIPIENT',
      { permanent: true, statusCode: 400 }
    );
  }
  if (ccList.length > MAX_RECIPIENTS_PER_FIELD || bccList.length > MAX_RECIPIENTS_PER_FIELD) {
    throw createEmailError(
      `CC and BCC fields may each contain at most ${MAX_RECIPIENTS_PER_FIELD} addresses.`,
      'INVALID_EMAIL_RECIPIENT',
      { permanent: true, statusCode: 400 }
    );
  }

  for (const addr of [...toList, ...ccList, ...bccList]) {
    if (!isValidEmailAddress(addr)) {
      throw createEmailError(
        `Invalid recipient email address: "${addr}".`,
        'INVALID_EMAIL_RECIPIENT',
        { permanent: true, statusCode: 400 }
      );
    }
  }

  const allDistinct = new Set([...toList, ...ccList, ...bccList].map((a) => a.toLowerCase()));
  if (allDistinct.size > MAX_TOTAL_RECIPIENTS) {
    throw createEmailError(
      `Total distinct recipients across To, CC, and BCC cannot exceed ${MAX_TOTAL_RECIPIENTS}.`,
      'INVALID_EMAIL_RECIPIENT',
      { permanent: true, statusCode: 400 }
    );
  }

  return { to: toList, cc: ccList, bcc: bccList };
}

export function getEmailProviderStatus() {
  const requestedRaw = String(process.env.EMAIL_PROVIDER || 'auto').trim().toLowerCase();
  const requestedProvider = ['auto', 'resend', 'sendgrid', 'smtp'].includes(requestedRaw) ? requestedRaw : 'auto';
  const from = String(process.env.EMAIL_FROM || '').trim();
  const hasFrom = Boolean(from);
  const fromValid = isValidSenderAddress(from);

  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  const sendgridKey = String(process.env.SENDGRID_API_KEY || '').trim();
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();

  let activeProvider = 'unconfigured';
  if (requestedProvider === 'resend') activeProvider = 'resend';
  else if (requestedProvider === 'sendgrid') activeProvider = 'sendgrid';
  else if (requestedProvider === 'smtp') activeProvider = 'smtp';
  else {
    if (resendKey) activeProvider = 'resend';
    else if (sendgridKey) activeProvider = 'sendgrid';
    else if (smtpHost) activeProvider = 'smtp';
  }

  let hasCredentials = false;
  let reason = null;
  if (activeProvider === 'resend') {
    hasCredentials = Boolean(resendKey);
    if (!hasCredentials) reason = 'RESEND_API_KEY is missing on the backend server.';
  } else if (activeProvider === 'sendgrid') {
    hasCredentials = Boolean(sendgridKey);
    if (!hasCredentials) reason = 'SENDGRID_API_KEY is missing on the backend server.';
  } else if (activeProvider === 'smtp') {
    const authConsistent = (!smtpUser && !smtpPass) || (Boolean(smtpUser) && Boolean(smtpPass));
    hasCredentials = Boolean(smtpHost && smtpPort > 0 && authConsistent);
    if (!smtpHost) reason = 'SMTP_HOST is missing on the backend server.';
    else if (!authConsistent) reason = 'Both SMTP_USER and SMTP_PASS must be set together when using SMTP auth.';
  } else {
    reason = 'Configure RESEND_API_KEY, SENDGRID_API_KEY, or SMTP_HOST along with EMAIL_FROM in backend/.env.';
  }

  if (!reason && !hasFrom) {
    reason = 'EMAIL_FROM sender address is missing in backend/.env.';
  } else if (!reason && !fromValid) {
    reason = 'EMAIL_FROM format is invalid (use "notifications@domain.com" or "TriggerX <notifications@domain.com>").';
  }

  const configured = Boolean(activeProvider !== 'unconfigured' && hasCredentials && hasFrom && fromValid);

  return {
    provider: activeProvider,
    requestedProvider,
    configured,
    hasApiKey: hasCredentials,
    hasFrom,
    fromValid,
    fromMasked: fromValid ? maskEmailAddress(from) : '',
    supportedProviders: ['resend', 'sendgrid', 'smtp'],
    reason
  };
}

function checkRateLimit(userId) {
  const maxPerMin = Math.max(1, parseInt(process.env.EMAIL_MAX_PER_MINUTE || '20', 10) || 20);
  const key = String(userId || 'global');
  const now = Date.now();
  const windowStart = now - 60_000;
  const recent = (userSendTimestamps.get(key) || []).filter((ts) => ts > windowStart);
  if (recent.length >= maxPerMin) {
    throw createEmailError(
      `Local outbound email rate limit reached (${maxPerMin}/min). Wait briefly before retrying.`,
      'EMAIL_RATE_LIMITED',
      { permanent: false, statusCode: 429, retryAfterMs: 5000 }
    );
  }
  recent.push(now);
  userSendTimestamps.set(key, recent);
}

function withCombinedTimeout(parentSignal, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Email provider request timed out after ${timeoutMs}ms.`));
  }, timeoutMs);
  const onParentAbort = () => controller.abort(parentSignal?.reason || new Error('Execution cancelled.'));
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      controller.abort(parentSignal.reason || new Error('Execution cancelled.'));
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    }
  };
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return 0;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(30_000, Math.round(secs * 1000));
  const targetMs = Date.parse(headerVal);
  if (Number.isFinite(targetMs)) return Math.min(30_000, Math.max(0, targetMs - Date.now()));
  return 0;
}

function mapHttpProviderError(providerLabel, status, bodyJson, headers) {
  const msg =
    bodyJson?.message ||
    bodyJson?.error?.message ||
    bodyJson?.errors?.[0]?.message ||
    `HTTP ${status}`;

  if (status === 401 || status === 403) {
    return createEmailError(
      `${providerLabel} authentication failed (${status}): ${msg}`,
      'EMAIL_PROVIDER_AUTH_FAILED',
      { permanent: true, statusCode: status }
    );
  }
  if (status === 400 || status === 404 || status === 422) {
    return createEmailError(
      `${providerLabel} rejected the email (${status}): ${msg}`,
      'EMAIL_PROVIDER_REJECTED',
      { permanent: true, statusCode: status }
    );
  }
  if (status === 429) {
    return createEmailError(
      `${providerLabel} rate limit exceeded (429): ${msg}`,
      'EMAIL_RATE_LIMITED',
      { permanent: false, statusCode: 429, retryAfterMs: parseRetryAfterMs(headers?.get?.('retry-after')) || 1000 }
    );
  }
  return createEmailError(
    `${providerLabel} transient error (${status}): ${msg}`,
    'EMAIL_PROVIDER_TRANSIENT',
    { permanent: false, statusCode: status }
  );
}

async function sendViaResend({ from, to, cc, bcc, subject, text, html, idempotencyKey, signal, timeoutMs }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const endpoint = String(process.env.RESEND_API_URL || 'https://api.resend.com/emails').trim();
  const timeout = withCombinedTimeout(signal, timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
      },
      body: JSON.stringify({
        from,
        to,
        ...(cc.length > 0 ? { cc } : {}),
        ...(bcc.length > 0 ? { bcc } : {}),
        subject,
        ...(text ? { text } : {}),
        ...(html ? { html } : {})
      }),
      signal: timeout.signal
    });

    const parsedJson = await response.json().catch(() => null);
    if (!response.ok) {
      throw mapHttpProviderError('Resend', response.status, parsedJson, response.headers);
    }

    return {
      provider: 'resend',
      messageId: parsedJson?.id ? String(parsedJson.id) : 'accepted'
    };
  } catch (error) {
    if (signal?.aborted) {
      throw createEmailError('Execution cancelled.', 'CANCELLED', { permanent: true, statusCode: 499 });
    }
    if (error?.name === 'AbortError' || timeout.signal.aborted) {
      throw createEmailError('Resend request timed out.', 'EMAIL_PROVIDER_TIMEOUT', { permanent: false, statusCode: 504 });
    }
    if (error?.code?.startsWith('EMAIL_')) throw error;
    throw createEmailError(`Resend network failure: ${error.message}`, 'EMAIL_PROVIDER_TRANSIENT', { permanent: false, statusCode: 502 });
  } finally {
    timeout.dispose();
  }
}

async function sendViaSendGrid({ from, to, cc, bcc, subject, text, html, signal, timeoutMs }) {
  const apiKey = String(process.env.SENDGRID_API_KEY || '').trim();
  const endpoint = String(process.env.SENDGRID_API_URL || 'https://api.sendgrid.com/v3/mail/send').trim();
  const sender = parseSenderAddress(from);
  const timeout = withCombinedTimeout(signal, timeoutMs);

  const content = [];
  if (text) content.push({ type: 'text/plain', value: text });
  if (html) content.push({ type: 'text/html', value: html });

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        personalizations: [
          {
            to: to.map((email) => ({ email })),
            ...(cc.length > 0 ? { cc: cc.map((email) => ({ email })) } : {}),
            ...(bcc.length > 0 ? { bcc: bcc.map((email) => ({ email })) } : {})
          }
        ],
        from: sender.name ? { email: sender.email, name: sender.name } : { email: sender.email },
        subject,
        content
      }),
      signal: timeout.signal
    });

    const parsedJson = await response.json().catch(() => null);
    if (!response.ok) {
      throw mapHttpProviderError('SendGrid', response.status, parsedJson, response.headers);
    }

    return {
      provider: 'sendgrid',
      messageId: response.headers.get('x-message-id') || 'accepted'
    };
  } catch (error) {
    if (signal?.aborted) {
      throw createEmailError('Execution cancelled.', 'CANCELLED', { permanent: true, statusCode: 499 });
    }
    if (error?.name === 'AbortError' || timeout.signal.aborted) {
      throw createEmailError('SendGrid request timed out.', 'EMAIL_PROVIDER_TIMEOUT', { permanent: false, statusCode: 504 });
    }
    if (error?.code?.startsWith('EMAIL_')) throw error;
    throw createEmailError(`SendGrid network failure: ${error.message}`, 'EMAIL_PROVIDER_TRANSIENT', { permanent: false, statusCode: 502 });
  } finally {
    timeout.dispose();
  }
}

async function sendViaSmtp({ from, to, cc, bcc, subject, text, html, idempotencyKey, signal, timeoutMs }) {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const rejectUnauthorized = process.env.SMTP_REJECT_UNAUTHORIZED !== 'false';

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {}),
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
    tls: { rejectUnauthorized }
  });

  const onAbort = () => {
    try {
      transporter.close();
    } catch {
      // ignore close errors
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    if (signal?.aborted) {
      throw createEmailError('Execution cancelled.', 'CANCELLED', { permanent: true, statusCode: 499 });
    }
    const info = await transporter.sendMail({
      from,
      to: to.join(', '),
      ...(cc.length > 0 ? { cc: cc.join(', ') } : {}),
      ...(bcc.length > 0 ? { bcc: bcc.join(', ') } : {}),
      subject,
      ...(text ? { text } : {}),
      ...(html ? { html } : {}),
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : undefined
    });

    return {
      provider: 'smtp',
      messageId: info?.messageId ? String(info.messageId) : 'accepted'
    };
  } catch (error) {
    if (signal?.aborted) {
      throw createEmailError('Execution cancelled.', 'CANCELLED', { permanent: true, statusCode: 499 });
    }
    if (error?.code === 'EMAIL_NOT_CONFIGURED' || error?.code === 'CANCELLED') throw error;

    const smtpCode = Number(error?.responseCode || 0);
    if (error?.code === 'EAUTH' || smtpCode === 535 || smtpCode === 534) {
      throw createEmailError(`SMTP authentication failed (${smtpCode || error.code}): check SMTP credentials.`, 'EMAIL_PROVIDER_AUTH_FAILED', {
        permanent: true,
        statusCode: 401
      });
    }
    if (smtpCode >= 500 && smtpCode < 600) {
      throw createEmailError(`SMTP server rejected message (${smtpCode}): ${error.response || error.message}`, 'EMAIL_PROVIDER_REJECTED', {
        permanent: true,
        statusCode: 422
      });
    }
    if (smtpCode === 421 || smtpCode === 451 || smtpCode === 452) {
      throw createEmailError(`SMTP transient rate/availability error (${smtpCode}): ${error.message}`, 'EMAIL_RATE_LIMITED', {
        permanent: false,
        statusCode: 429
      });
    }
    if (error?.code === 'ETIMEDOUT' || error?.code === 'ESOCKETTIMEDOUT') {
      throw createEmailError(`SMTP connection timed out after ${timeoutMs}ms.`, 'EMAIL_PROVIDER_TIMEOUT', {
        permanent: false,
        statusCode: 504
      });
    }
    throw createEmailError(`SMTP delivery error: ${error.message}`, 'EMAIL_PROVIDER_TRANSIENT', {
      permanent: false,
      statusCode: 502
    });
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      transporter.close();
    } catch {
      // ignore
    }
  }
}

async function sleepAbortableLocal(ms, signal) {
  if (!ms || ms <= 0) return;
  await new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createEmailError('Execution cancelled.', 'CANCELLED', { permanent: true, statusCode: 499 }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createEmailError('Execution cancelled.', 'CANCELLED', { permanent: true, statusCode: 499 }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function sendTransactionalEmail({
  userId = null,
  to,
  cc = [],
  bcc = [],
  subject,
  text = '',
  html = '',
  idempotencyKey = '',
  signal = null,
  timeoutMs = Number(process.env.EMAIL_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
  transientRetries = 1
}) {
  const status = getEmailProviderStatus();
  if (!status.configured) {
    const code = status.provider === 'unconfigured' || !status.hasApiKey
      ? 'EMAIL_NOT_CONFIGURED'
      : 'INVALID_EMAIL_SENDER';
    throw createEmailError(
      status.reason || 'Email provider is not configured on the backend server.',
      code,
      { permanent: true, statusCode: 503 }
    );
  }

  const resolvedRecipients = validateResolvedRecipients({ to, cc, bcc });
  const cleanSubject = String(subject || '').replace(/[\r\n]+/g, ' ').trim();
  if (!cleanSubject || cleanSubject.length > 200) {
    throw createEmailError(
      'Email requires a subject between 1 and 200 characters.',
      'INVALID_EMAIL_SUBJECT',
      { permanent: true, statusCode: 400 }
    );
  }

  const cleanText = typeof text === 'string' ? text.trim().slice(0, 10_000) : '';
  const cleanHtml = typeof html === 'string' ? html.trim().slice(0, 25_000) : '';
  if (!cleanText && !cleanHtml) {
    throw createEmailError(
      'Email requires a plain-text or HTML message body (1-10,000 characters).',
      'INVALID_EMAIL_BODY',
      { permanent: true, statusCode: 400 }
    );
  }

  if (userId) checkRateLimit(userId);

  const from = String(process.env.EMAIL_FROM || '').trim();
  const payload = {
    from,
    to: resolvedRecipients.to,
    cc: resolvedRecipients.cc,
    bcc: resolvedRecipients.bcc,
    subject: cleanSubject,
    text: cleanText,
    html: cleanHtml,
    idempotencyKey,
    signal,
    timeoutMs: Math.max(1000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS)
  };

  const dispatchOnce = () => {
    if (status.provider === 'resend') return sendViaResend(payload);
    if (status.provider === 'sendgrid') return sendViaSendGrid(payload);
    if (status.provider === 'smtp') return sendViaSmtp(payload);
    throw createEmailError('Unsupported email provider configuration.', 'EMAIL_NOT_CONFIGURED', { permanent: true, statusCode: 503 });
  };

  const maxAttempts = 1 + Math.min(3, Math.max(0, Number(transientRetries) || 0));
  let attempt = 0;
  let lastErr = null;
  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      const outcome = await dispatchOnce();
      return {
        provider: outcome.provider,
        messageId: outcome.messageId,
        status: 'accepted',
        attempts: attempt,
        acceptedAt: new Date().toISOString(),
        idempotencyKey,
        recipientCounts: {
          to: resolvedRecipients.to.length,
          cc: resolvedRecipients.cc.length,
          bcc: resolvedRecipients.bcc.length
        },
        recipients: resolvedRecipients
      };
    } catch (err) {
      lastErr = err;
      if (err?.permanent || attempt >= maxAttempts || signal?.aborted) {
        throw err;
      }
      const backoffMs = Math.min(5000, err?.retryAfterMs || 400 * attempt);
      await sleepAbortableLocal(backoffMs, signal);
    }
  }

  throw lastErr;
}
