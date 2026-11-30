import type { Response, NextFunction } from 'express';
import type { ApiRequest } from '../types/http';
import * as userRepository from '../DB/repositories/user.repository';
import { verifyAccessToken } from '../utils/token';

async function Authentication(req: ApiRequest, res: Response, next: NextFunction) {
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    return res.status(401).json({ message: 'Please log in.' });
  }

  const user = await userRepository.findByActiveSession(claims.sub, claims.sid);
  if (!user) return res.status(401).json({ message: 'Please log in.' });

  req.user = user;
  next();
}

export { Authentication };
