import fs from 'node:fs';
import path from 'node:path';
import { getStateDir } from './config.js';

const MAX_LOG_BYTES = 5 * 1024 * 1024;

function getLogFilePath() {
  const dir = path.join(getStateDir(), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'agent.log');
}

function rotateIfNeeded(logFile) {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > MAX_LOG_BYTES) {
      const rotated = `${logFile}.1`;
      if (fs.existsSync(rotated)) fs.unlinkSync(rotated);
      fs.renameSync(logFile, rotated);
    }
  } catch {
    // Non-fatal rotation error
  }
}

const SENSITIVE_KEY_PATTERN = /(token|secret|password|cookie|authorization|apikey|api_key|webhooksecret)/i;

export function redactSensitiveText(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/((?:agentToken|webhookSecret|password|token|secret)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]')
    .replace(/\b[0-9a-f]{48,}\b/gi, '[REDACTED_HEX]');
}

function redactMeta(value, depth = 0) {
  if (value === null || value === undefined || depth > 4) return value;
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map((item) => redactMeta(item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function writeLog(level, message, meta = null) {
  const timestamp = new Date().toISOString();
  const safeMessage = redactSensitiveText(message);
  const safeMeta = meta ? redactMeta(meta) : null;
  const entry = {
    at: timestamp,
    level,
    message: safeMessage,
    ...(safeMeta ? { meta: safeMeta } : {})
  };
  const line = JSON.stringify(entry);

  if (level === 'error') {
    console.error(`[${timestamp}] [ERROR] ${safeMessage}`, safeMeta || '');
  } else if (level === 'warn') {
    console.warn(`[${timestamp}] [WARN] ${safeMessage}`, safeMeta || '');
  } else {
    console.info(`[${timestamp}] [INFO] ${safeMessage}`, safeMeta || '');
  }

  try {
    const logFile = getLogFilePath();
    rotateIfNeeded(logFile);
    fs.appendFileSync(logFile, `${line}\n`, 'utf8');
  } catch {
    // Ignore file logging failure
  }
}

export const logger = {
  info: (msg, meta) => writeLog('info', msg, meta),
  warn: (msg, meta) => writeLog('warn', msg, meta),
  error: (msg, meta) => writeLog('error', msg, meta)
};
