import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { AccountStatus } from '../users/user.enums';
import { ChangePasswordDto, LoginDto } from './dto/auth.dto';
import { hashPassword, verifyPassword } from './password';
import { SessionsService } from './sessions/sessions.service';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

const INVALID_CREDENTIALS = 'Invalid email or password';

/** Verified when the email is unknown, so response time does not reveal it. */
const dummyHash = hashPassword('timing-equalizer-not-a-real-password-1');

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly jwt: JwtService,
  ) {}

  async login(
    dto: LoginDto,
  ): Promise<{ user: UserDocument; tokens: IssuedTokens }> {
    const user = await this.users.findByEmailWithPassword(dto.email);
    if (!user) {
      await verifyPassword(await dummyHash, dto.password);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw this.lockedException();
    }

    if (!(await verifyPassword(user.passwordHash, dto.password))) {
      const locked = await this.users.recordFailedLogin(user.id);
      if (locked) throw this.lockedException();
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (user.status === AccountStatus.SUSPENDED) {
      throw new ForbiddenException('Account suspended');
    }
    if (user.status === AccountStatus.DEACTIVATED) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.users.resetLoginFailures(user.id);
    const { session, refreshToken } = await this.sessions.create(user.id);
    return {
      user,
      tokens: {
        accessToken: await this.signAccessToken(user.id, session.id),
        refreshToken,
      },
    };
  }

  async refresh(refreshToken?: string): Promise<IssuedTokens> {
    const unauthorized = new UnauthorizedException('Authentication required');
    if (!refreshToken) throw unauthorized;

    const rotated = await this.sessions.rotate(refreshToken);
    if (!rotated) throw unauthorized;

    const userId = rotated.session.userId.toString();
    const user = await this.users.findById(userId);
    if (!user || user.status !== AccountStatus.ACTIVE) {
      await this.sessions.revoke(rotated.session.id);
      throw unauthorized;
    }

    return {
      accessToken: await this.signAccessToken(userId, rotated.session.id),
      refreshToken: rotated.refreshToken,
    };
  }

  async changePassword(
    userId: string,
    sessionId: string,
    dto: ChangePasswordDto,
  ): Promise<void> {
    const user = await this.users.findByIdWithPassword(userId);
    if (!user) throw new UnauthorizedException('Authentication required');

    if (!(await verifyPassword(user.passwordHash, dto.currentPassword))) {
      throw new BadRequestException('Current password is incorrect');
    }
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException(
        'New password must differ from the current password',
      );
    }

    await this.users.setPassword(userId, await hashPassword(dto.newPassword), {
      mustChangePassword: false,
    });
    await this.sessions.revokeAllForUser(userId, sessionId);
  }

  private signAccessToken(userId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync({ sub: userId, sid: sessionId });
  }

  private lockedException(): HttpException {
    return new HttpException(
      'Account locked after too many failed login attempts. Try again in 15 minutes.',
      HttpStatus.LOCKED,
    );
  }
}
