import type { Response } from 'express';
import type { ApiRequest } from '../../types/http';
import type { RegisterInput, LoginInput, ProfileInput } from './user.validation';
import * as userRepository from '../../DB/repositories/user.repository';
import * as sessionRepository from '../../DB/repositories/session.repository';
import { hashPassword, matchesPassword } from '../../utils/hash';
import { accessToken, newRefreshToken, refreshHash } from '../../utils/token';

const cookieName = 'booking_refresh';
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/api/v1/auth'
};

function readRefreshCookie(req: ApiRequest) {
  const cookies = (req.headers.cookie || '').split(';').map(part => part.trim());
  const entry = cookies.find(part => part.startsWith(cookieName + '='));
  const token = entry?.slice(cookieName.length + 1);
  return token && /^[0-9a-f]{64}$/.test(token) ? token : null;
}

async function register(req: ApiRequest<RegisterInput>, res: Response) {
  const { name, email, password } = req.body;
  const user = await userRepository.createUser(name, email, await hashPassword(password));
  if (!user) return res.status(409).json({ message: 'Email already registered.' });
  res.status(201).json({ user });
}

async function login(req: ApiRequest<LoginInput>, res: Response) {
  const { email, password } = req.body;
  const user = await userRepository.findByEmail(email);
  if (!user || !await matchesPassword(password, user.password_hash)) {
    return res.status(401).json({ message: 'Invalid email or password.' });
  }

  const refreshToken = newRefreshToken();
  const expiresAt = new Date(Date.now() + sessionLifetime);
  const session = await sessionRepository.createSession(user.id, refreshHash(refreshToken), expiresAt);
  res.cookie(cookieName, refreshToken, { ...cookieOptions, expires: expiresAt });
  res.json({ accessToken: accessToken(user.id, session.id) });
}

async function refresh(req: ApiRequest, res: Response) {
  const previous = readRefreshCookie(req);
  if (!previous) return res.status(401).json({ message: 'Please log in.' });

  const nextToken = newRefreshToken();
  const session = await sessionRepository.rotateRefreshToken(refreshHash(previous), refreshHash(nextToken));
  if (!session) return res.status(401).json({ message: 'Please log in.' });

  res.cookie(cookieName, nextToken, { ...cookieOptions, expires: session.expires_at });
  res.json({ accessToken: accessToken(session.user_id, session.id) });
}

async function logout(req: ApiRequest, res: Response) {
  const token = readRefreshCookie(req);
  if (token) await sessionRepository.revokeSession(refreshHash(token));
  res.clearCookie(cookieName, cookieOptions).sendStatus(204);
}

function getProfile(req: ApiRequest, res: Response) {
  res.json({ user: req.user });
}

async function updateProfile(req: ApiRequest<ProfileInput>, res: Response) {
  const user = await userRepository.updateName(req.user!.id, req.body.name);
  res.json({ user });
}

export { register, login, refresh, logout, getProfile, updateProfile };
