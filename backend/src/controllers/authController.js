import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { RevokedToken } from '../models/RevokedToken.js';
import { COOKIE_NAME, getJwtSecret, getToken } from '../middleware/requireAuth.js';

const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_BYTES = 72;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_POLICY = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/;

function publicUser(user) {
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    createdAt: user.createdAt
  };
}

function resolveCookieFlags(req) {
  const isProd = process.env.NODE_ENV === 'production';
  const isHttpsRequest = Boolean(
    req?.secure || req?.get?.('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase() === 'https'
  );
  const secure = process.env.COOKIE_SECURE === 'true'
    ? true
    : process.env.COOKIE_SECURE === 'false'
      ? false
      : (isProd && isHttpsRequest);

  let defaultSameSite = 'lax';
  if (isProd && secure) {
    // Cross-site web deployments (e.g., Vercel frontend + Render/Railway API) require SameSite=None over HTTPS
    const origin = req?.get?.('origin');
    const host = req?.get?.('host');
    if (origin && host) {
      try {
        if (new URL(origin).host !== host) {
          defaultSameSite = 'none';
        }
      } catch {
        // ignore invalid origin
      }
    }
  }

  const sameSite = ['lax', 'strict', 'none'].includes((process.env.COOKIE_SAME_SITE || '').toLowerCase())
    ? process.env.COOKIE_SAME_SITE.toLowerCase()
    : defaultSameSite;
  return { secure, sameSite: sameSite === 'none' && !secure ? 'lax' : sameSite };
}

function issueSession(req, res, user) {
  const jti = randomUUID();
  const token = jwt.sign(
    { tv: user.tokenVersion ?? 0 },
    getJwtSecret(),
    {
      subject: user._id.toString(),
      jwtid: jti,
      expiresIn: process.env.JWT_EXPIRES_IN || '1d',
      algorithm: 'HS256'
    }
  );

  const { secure, sameSite } = resolveCookieFlags(req);

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/'
  });

  return token;
}

function invalidRequest(res, message) {
  return res.status(400).json({
    success: false,
    error: { code: 'VALIDATION_ERROR', message }
  });
}

export async function signup(req, res, next) {
  try {
    getJwtSecret();
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (fullName.length < 2 || fullName.length > 80) {
      return invalidRequest(res, 'Full name must be between 2 and 80 characters.');
    }
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return invalidRequest(res, 'Enter a valid email address.');
    }
    if (
      password.length < PASSWORD_MIN_LENGTH ||
      Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES ||
      !PASSWORD_POLICY.test(password)
    ) {
      return invalidRequest(
        res,
        'Password must be at least 12 characters and include an uppercase letter, a lowercase letter, a number, and a symbol. Maximum length is 72 UTF-8 bytes.'
      );
    }
    if (password !== confirmPassword) {
      return invalidRequest(res, 'Passwords do not match.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ fullName, email, passwordHash });
    const token = issueSession(req, res, user);

    return res.status(201).json({
      success: true,
      message: 'Your TriggerX account has been created.',
      data: { user: publicUser(user), token }
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        error: { code: 'EMAIL_ALREADY_REGISTERED', message: 'An account with this email already exists.' }
      });
    }
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    getJwtSecret();
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (email.length > 254 || !EMAIL_PATTERN.test(email) || password.length === 0 || password.length > 1024) {
      return invalidRequest(res, 'Enter a valid email address and password.');
    }

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' }
      });
    }

    const token = issueSession(req, res, user);
    return res.status(200).json({
      success: true,
      message: 'You are signed in.',
      data: { user: publicUser(user), token }
    });
  } catch (error) {
    return next(error);
  }
}

export function getCurrentUser(req, res) {
  return res.status(200).json({
    success: true,
    data: { user: publicUser(req.user) }
  });
}

export async function logout(req, res) {
  const token = getToken(req);
  if (token) {
    try {
      const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
      if (payload?.jti && payload?.sub) {
        const expMs = typeof payload.exp === 'number' ? payload.exp * 1000 : Date.now() + 86_400_000;
        await RevokedToken.updateOne(
          { jti: String(payload.jti) },
          {
            $setOnInsert: {
              jti: String(payload.jti),
              userId: payload.sub,
              expiresAt: new Date(expMs)
            }
          },
          { upsert: true }
        ).catch(() => {});
      }
    } catch {
      // Token may already be expired or invalid; cookie will still be cleared
    }
  }

  const { secure, sameSite } = resolveCookieFlags(req);
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/'
  });

  return res.status(200).json({
    success: true,
    message: 'You have been signed out.'
  });
}

export async function revokeAllSessions(req, res, next) {
  try {
    await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
    const { secure, sameSite } = resolveCookieFlags(req);
    res.clearCookie(COOKIE_NAME, {
      httpOnly: true,
      secure,
      sameSite,
      path: '/'
    });
    return res.status(200).json({
      success: true,
      message: 'All active web sessions have been signed out.'
    });
  } catch (error) {
    return next(error);
  }
}
