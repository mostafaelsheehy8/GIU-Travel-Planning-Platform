import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomBytes } from 'crypto';
import { Model, Types } from 'mongoose';
import { AuthToken, AuthTokenType } from './auth-token.schema';

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

const TTL_MS: Record<AuthTokenType, number> = {
  EMAIL_VERIFICATION: EMAIL_VERIFICATION_TTL_MS,
  PASSWORD_RESET: PASSWORD_RESET_TTL_MS,
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthTokensService {
  constructor(
    @InjectModel(AuthToken.name) private readonly tokens: Model<AuthToken>,
  ) {}

  /**
   * Creates a new link token and returns it. Any earlier token of the same
   * type for this user stops working (ACC-07: a newer request invalidates it).
   */
  async issue(
    userId: string,
    type: AuthTokenType,
    now = new Date(),
  ): Promise<string> {
    await this.tokens.deleteMany({ userId: new Types.ObjectId(userId), type });
    const token = randomBytes(32).toString('base64url');
    await this.tokens.create({
      userId,
      type,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + TTL_MS[type]),
    });
    return token;
  }

  /**
   * Uses a token once: returns its user id and deletes it, or returns null if
   * it is unknown, already used, replaced or expired. Deleting in the same
   * operation means two requests with the same link cannot both succeed.
   */
  async consume(
    token: string,
    type: AuthTokenType,
    now = new Date(),
  ): Promise<string | null> {
    const found = await this.tokens.findOneAndDelete({
      tokenHash: hashToken(token),
      type,
      expiresAt: { $gt: now },
    });
    return found ? found.userId.toString() : null;
  }
}
