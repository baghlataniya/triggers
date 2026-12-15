import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Device } from '../models/Device.js';
import { RevokedToken } from '../models/RevokedToken.js';

const COOKIE_NAME = 'triggerx_session';

function getToken(req) {
  const authorization = req.get('authorization');
  if (authorization?.startsWith('Bearer ')) {
    return authorization.slice(7).trim();
  }

  const cookie = req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));

  if (!cookie) return null;

  try {
    return decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1));
  } catch {
    return null;
  }
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    const error = new Error('JWT_SECRET must be configured with at least 32 bytes.');
    error.status = 500;
    error.code = 'AUTH_CONFIGURATION_ERROR';
    throw error;
  }
  return secret;
}

export async function requireAuth(req, res, next) {
  const token = getToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      error: { code: 'AUTH_REQUIRED', message: 'Please sign in to continue.' }
    });
  }

  try {
    const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (typeof payload !== 'object' || typeof payload.sub !== 'string' || !mongoose.isValidObjectId(payload.sub)) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Your session is invalid. Please sign in again.' }
      });
    }

    if (payload.jti) {
      const revoked = await RevokedToken.exists({ jti: String(payload.jti) });
      if (revoked) {
        return res.status(401).json({
          success: false,
          error: { code: 'TOKEN_REVOKED', message: 'Your session has been signed out. Please sign in again.' }
        });
      }
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Your session is invalid. Please sign in again.' }
      });
    }

    if (typeof payload.tv === 'number' && payload.tv !== (user.tokenVersion ?? 0)) {
      return res.status(401).json({
        success: false,
        error: { code: 'TOKEN_REVOKED', message: 'Your session was invalidated. Please sign in again.' }
      });
    }

    req.user = user;
    req.authPayload = payload;
    return next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError || error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({
        success: false,
        error: {
          code: error instanceof jwt.TokenExpiredError ? 'SESSION_EXPIRED' : 'INVALID_TOKEN',
          message: 'Your session is invalid or expired. Please sign in again.'
        }
      });
    }
    return next(error);
  }
}

export async function requireAuthOrAgent(req, res, next) {
  const agentToken = req.get('X-TriggerX-Agent-Token');
  const deviceId = req.get('X-TriggerX-Device-Id');

  if (agentToken && deviceId) {
    try {
      const tokenHash = createHash('sha256').update(agentToken).digest('hex');
      const device = await Device.findOne({ deviceId, agentTokenHash: tokenHash }).select('+userId');
      if (!device || device.revoked) {
        return res.status(401).json({
          success: false,
          error: { code: 'INVALID_AGENT_TOKEN', message: 'Desktop agent authentication failed or device revoked.' }
        });
      }
      const user = await User.findById(device.userId);
      if (!user) {
        return res.status(401).json({
          success: false,
          error: { code: 'INVALID_AGENT_TOKEN', message: 'Desktop agent user no longer exists.' }
        });
      }
      req.user = user;
      req.agentDevice = device;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  return requireAuth(req, res, next);
}

export { COOKIE_NAME, getJwtSecret, getToken };
