export const SAFE_ACTION_TYPES = [
  'open_url',
  'open_app',
  'open_folder',
  'open_file',
  'check_app_running',
  'show_notification',
  'focus_mode',
  'http_request',
  'wait_for_port',
  'delay',
  'if_condition'
];

export const SENSITIVE_ACTION_TYPES = [
  'close_app',
  'docker_control',
  'shell_command',
  'send_email'
];

export const ALL_ACTION_TYPES = [...SAFE_ACTION_TYPES, ...SENSITIVE_ACTION_TYPES];

// Strictly allowlisted shell command prefixes for consent-gated shell_command actions
export const ALLOWED_SHELL_COMMAND_PREFIXES = [
  'docker ps',
  'docker start ',
  'docker stop ',
  'docker compose up',
  'docker compose down',
  'docker-compose up',
  'docker-compose down',
  'git status',
  'npm run ',
  'mvn ',
  'gradle ',
  'code ',
  'echo '
];

export const DANGEROUS_SHELL_PATTERNS = [
  /[;&|`$<>]/,
  /\b(rm\s+-rf|del\s+\/f|format\s+|mkfs|shutdown|restart-computer|stop-computer|reg\s+delete|netsh\s+advfirewall|powershell\s+-enc|invoke-expression|iex\b|curl\s+.*\|)/i
];

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isValidHttpUrl(value) {
  try {
    const url = new URL(String(value).trim());
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    if (url.username || url.password) return false;
    return true;
  } catch {
    return false;
  }
}

export function isSensitiveAction(action) {
  if (!action) return false;
  return SENSITIVE_ACTION_TYPES.includes(action.type) || Boolean(action.requiresConsent);
}

export function flattenActionTree(actions = []) {
  const flat = [];
  const visit = (list) => {
    if (!Array.isArray(list)) return;
    for (const act of list) {
      if (!act || typeof act !== 'object') continue;
      flat.push(act);
      const cfg = act.configuration;
      if (cfg && typeof cfg === 'object') {
        if (Array.isArray(cfg.thenActions)) visit(cfg.thenActions);
        if (Array.isArray(cfg.elseActions)) visit(cfg.elseActions);
      }
    }
  };
  visit(actions);
  return flat;
}

export function normalizeActionTree(actions = [], options = {}) {
  const {
    normalizeType = (t) => String(t || '').trim(),
    approveSensitiveActions = false,
    requireConsent = false,
    preserveExtraFields = true
  } = options;

  const visit = (list) => {
    if (!Array.isArray(list)) return [];
    return list.map((raw, idx) => {
      const act = raw && typeof raw === 'object' ? raw : {};
      const type = normalizeType(act.type);
      const sensitive = isSensitiveAction({ type, requiresConsent: act.requiresConsent });
      const granted = sensitive ? Boolean(approveSensitiveActions || act.consentGranted) : false;

      if (requireConsent && sensitive && !granted) {
        const err = new Error(`Explicit user approval is required for sensitive action "${type}".`);
        err.status = 403;
        err.code = 'CONSENT_REQUIRED';
        throw err;
      }

      const rawConfig = act.configuration && typeof act.configuration === 'object' ? { ...act.configuration } : {};
      if (Array.isArray(rawConfig.thenActions)) {
        rawConfig.thenActions = visit(rawConfig.thenActions);
      }
      if (Array.isArray(rawConfig.elseActions)) {
        rawConfig.elseActions = visit(rawConfig.elseActions);
      }

      const base = preserveExtraFields ? { ...act } : {};
      return {
        ...base,
        type,
        target: typeof act.target === 'string' ? act.target.trim() : String(act.target || '').trim(),
        label: typeof act.label === 'string' ? act.label.trim() : String(act.label || '').trim(),
        order: typeof act.order === 'number' ? act.order : idx,
        delayMs: Math.max(0, Number(act.delayMs) || 0),
        onError: act.onError === 'continue' ? 'continue' : 'stop',
        retryCount: Math.min(3, Math.max(0, Number(act.retryCount) || 0)),
        retryDelayMs: Math.min(30000, Math.max(0, Number(act.retryDelayMs) || 1000)),
        requiresConsent: sensitive,
        consentGranted: granted,
        configuration: rawConfig
      };
    });
  };

  return visit(actions);
}

export function validateActionTreeTargets(actions = []) {
  const errors = [];
  for (const act of flattenActionTree(actions)) {
    if (!act.target) {
      errors.push(`Missing target path or URL for "${act.label || act.type}". Reply in chat with the path/URL or set it in Customize in Builder.`);
      continue;
    }
    if ((act.type === 'open_url' || act.type === 'http_request') && !isValidHttpUrl(act.target)) {
      errors.push(`Invalid HTTP(S) URL target for ${act.type}: "${act.target}".`);
    }
    if (act.type === 'shell_command') {
      const check = validateShellCommandTarget(act.target);
      if (!check.valid) errors.push(check.reason);
    }
    if (act.type === 'send_email') {
      const ccRaw = act.configuration?.cc;
      const bccRaw = act.configuration?.bcc;
      const recipientTokens = String(act.target || '')
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const invalidRecipient = recipientTokens.find(
        (r) => !/\{\{\s*[A-Za-z0-9_.]+\s*\}\}/.test(r) && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(r)
      );
      if (invalidRecipient) {
        errors.push(`Invalid recipient email address: "${invalidRecipient}".`);
      }
      for (const extraRaw of [ccRaw, bccRaw]) {
        if (!extraRaw) continue;
        const extraTokens = Array.isArray(extraRaw)
          ? extraRaw.map((s) => String(s || '').trim()).filter(Boolean)
          : String(extraRaw).split(/[,;]/).map((s) => s.trim()).filter(Boolean);
        const invalidExtra = extraTokens.find(
          (r) => !/\{\{\s*[A-Za-z0-9_.]+\s*\}\}/.test(r) && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(r)
        );
        if (invalidExtra) {
          errors.push(`Invalid CC/BCC email address: "${invalidExtra}".`);
        }
      }
    }
  }
  return errors;
}

export function validateShellCommandTarget(command) {
  const text = String(command || '').trim();
  if (!text || text.length > 500) {
    return { valid: false, reason: 'Shell command must be between 1 and 500 characters.' };
  }
  if (DANGEROUS_SHELL_PATTERNS.some((pattern) => pattern.test(text))) {
    return { valid: false, reason: 'Shell command contains blocked operators or unsafe system keywords.' };
  }
  const lower = text.toLowerCase();
  const isAllowlisted = ALLOWED_SHELL_COMMAND_PREFIXES.some((prefix) => lower.startsWith(prefix));
  if (!isAllowlisted) {
    return {
      valid: false,
      reason: `Shell command must start with an allowlisted prefix (${ALLOWED_SHELL_COMMAND_PREFIXES.join(', ')}).`
    };
  }
  return { valid: true };
}
