const PLACEHOLDER_SECRETS = new Set([
  'changeme',
  'secret',
  'dev-secret',
  '<generate-a-unique-secret-of-at-least-32-bytes>'
]);

export function getAllowedOrigins() {
  const configured = [];
  for (const raw of [process.env.CLIENT_URL, process.env.CORS_ORIGINS]) {
    if (!raw || typeof raw !== 'string') continue;
    for (const part of raw.split(',')) {
      const cleaned = part.trim().replace(/\/$/, '');
      if (cleaned && cleaned !== '*') {
        configured.push(cleaned);
      }
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    configured.push(
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:5174',
      'http://127.0.0.1:5174',
      'http://localhost:4173',
      'http://127.0.0.1:4173'
    );
  }

  if (configured.length === 0) {
    configured.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }

  return [...new Set(configured)];
}

export function isOriginAllowed(origin) {
  const isProd = process.env.NODE_ENV === 'production';
  if (!origin) return true;
  if (!isProd && (origin === 'null' || origin.startsWith('file://'))) return true;

  // Desktop Electron local loopback UI origin (never wildcard external sites)
  if (/^http:\/\/127\.0\.0\.1:\d+$/i.test(origin) && process.env.ALLOW_DESKTOP_LOOPBACK !== 'false') {
    return true;
  }

  const normalized = origin.replace(/\/$/, '');
  const allowed = getAllowedOrigins();
  if (allowed.includes(normalized)) {
    return true;
  }

  if (process.env.ALLOW_VERCEL_PREVIEWS === 'true') {
    if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalized)) {
      return true;
    }
  }

  return false;
}

export function validateEnvironment() {
  const errors = [];
  const warnings = [];
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  if (!process.env.MONGODB_URI || !process.env.MONGODB_URI.trim()) {
    errors.push('MONGODB_URI is required.');
  }

  const jwtSecret = process.env.JWT_SECRET || '';
  if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    errors.push('JWT_SECRET must be configured with at least 32 UTF-8 bytes.');
  } else if (PLACEHOLDER_SECRETS.has(jwtSecret.trim())) {
    errors.push('JWT_SECRET uses an insecure placeholder value. Generate a random 32+ byte secret.');
  }

  if (isProd) {
    if (!process.env.CLIENT_URL && !process.env.CORS_ORIGINS) {
      errors.push('CLIENT_URL or CORS_ORIGINS must be explicitly set in production.');
    }
    if ((process.env.CLIENT_URL || '').includes('*') || (process.env.CORS_ORIGINS || '').includes('*')) {
      errors.push('Wildcard (*) CORS origins are forbidden in production.');
    }
  }

  if (!process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY) {
    warnings.push('No GEMINI_API_KEY or OPENAI_API_KEY configured; deterministic built-in AI compiler is active.');
  }
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    warnings.push('VAPID keys are not set; Web Push browser notifications are disabled.');
  }
  const hasEmailProvider = Boolean(
    process.env.RESEND_API_KEY || process.env.SENDGRID_API_KEY || process.env.SMTP_HOST
  );
  if (!hasEmailProvider || !process.env.EMAIL_FROM) {
    warnings.push('No email provider (RESEND_API_KEY / SENDGRID_API_KEY / SMTP_HOST) and EMAIL_FROM configured; send_email actions will error until configured.');
  }

  if (errors.length > 0) {
    const details = errors.map((e) => ` - ${e}`).join('\n');
    throw new Error(`Backend environment validation failed:\n${details}`);
  }

  return {
    nodeEnv,
    isProd,
    port: parseInt(process.env.PORT || '5001', 10),
    corsOrigins: getAllowedOrigins(),
    warnings
  };
}
