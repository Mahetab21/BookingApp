import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { tokenSecret } from '../config/environment';

function accessToken(userId: string, sessionId: string) {
  return jwt.sign({ sid: sessionId }, tokenSecret(), {
    algorithm: 'HS256', subject: userId, issuer: 'bookingapp', jwtid: randomUUID(), expiresIn: '15m'
  });
}

function verifyAccessToken(token: string | undefined) {
  if (!token) throw new jwt.JsonWebTokenError('Missing token');
  const claims = jwt.verify(token, tokenSecret(), { algorithms: ['HS256'], issuer: 'bookingapp' });
  if (typeof claims === 'string' || typeof claims.sub !== 'string' || typeof claims.sid !== 'string') {
    throw new jwt.JsonWebTokenError('Invalid session claims');
  }
  return { sub: claims.sub, sid: claims.sid };
}

function newRefreshToken() {
  return randomBytes(32).toString('hex');
}

function refreshHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export { accessToken, verifyAccessToken, newRefreshToken, refreshHash };
