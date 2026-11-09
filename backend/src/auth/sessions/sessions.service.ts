import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomBytes } from 'crypto';
import { Model } from 'mongoose';
import { Session, SessionDocument } from './session.schema';

export const SESSION_IDLE_LIMIT_MS = 30 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectModel(Session.name) private readonly sessions: Model<Session>,
  ) {}

  async create(
    userId: string,
  ): Promise<{ session: SessionDocument; refreshToken: string }> {
    const refreshToken = newToken();
    const now = Date.now();
    const session = await this.sessions.create({
      userId,
      refreshTokenHash: hashToken(refreshToken),
      lastActivityAt: new Date(now),
      expiresAt: new Date(now + SESSION_IDLE_LIMIT_MS),
    });
    return { session, refreshToken };
  }

  /** Counts an authenticated request; returns null if revoked or idle too long. */
  touch(sessionId: string): Promise<SessionDocument | null> {
    const now = Date.now();
    return this.sessions.findOneAndUpdate(
      { _id: sessionId, revokedAt: null, expiresAt: { $gt: new Date(now) } },
      {
        lastActivityAt: new Date(now),
        expiresAt: new Date(now + SESSION_IDLE_LIMIT_MS),
      },
      { new: true },
    );
  }

  /**
   * Swaps the refresh token atomically, so a token works only once. It does not
   * extend the idle window: a client refreshing on a timer is not user activity.
   */
  async rotate(
    refreshToken: string,
  ): Promise<{ session: SessionDocument; refreshToken: string } | null> {
    const next = newToken();
    const session = await this.sessions.findOneAndUpdate(
      {
        refreshTokenHash: hashToken(refreshToken),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { refreshTokenHash: hashToken(next) },
      { new: true },
    );
    return session ? { session, refreshToken: next } : null;
  }

  async revoke(sessionId: string): Promise<void> {
    await this.sessions.updateOne(
      { _id: sessionId, revokedAt: null },
      { revokedAt: new Date() },
    );
  }

  async revokeByRefreshToken(refreshToken: string): Promise<void> {
    await this.sessions.updateOne(
      { refreshTokenHash: hashToken(refreshToken), revokedAt: null },
      { revokedAt: new Date() },
    );
  }

  async revokeAllForUser(
    userId: string,
    exceptSessionId?: string,
  ): Promise<void> {
    await this.sessions.updateMany(
      {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { _id: { $ne: exceptSessionId } } : {}),
      },
      { revokedAt: new Date() },
    );
  }
}
