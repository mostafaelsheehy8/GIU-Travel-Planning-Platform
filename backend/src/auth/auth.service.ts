import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { MAILER, Mailer } from '../mail/mail.port';
import { UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { AccountStatus } from '../users/user.enums';
import {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import { hashPassword, verifyPassword } from './password';
import { SessionsService } from './sessions/sessions.service';
import { AuthTokensService } from './tokens/auth-tokens.service';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

const INVALID_CREDENTIALS = 'Invalid email or password';
const INVALID_LINK = 'The link is invalid, already used or expired';

/** Verified when the email is unknown, so response time does not reveal it. */
const dummyHash = hashPassword('timing-equalizer-not-a-real-password-1');

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly jwt: JwtService,
    private readonly tokens: AuthTokensService,
    @Inject(MAILER) private readonly mailer: Mailer,
    private readonly config: ConfigService,
  ) {}

  /**
   * ACC-01 and ACC-02: creates the account and emails the verification link.
   * A failed email does not undo the registration; the user can ask for a new
   * link with POST /auth/resend-verification.
   */
  async register(dto: RegisterDto): Promise<UserDocument> {
    const user = await this.users.register(dto);
    try {
      await this.sendVerification(user);
    } catch (error) {
      this.logger.error(`Verification email to user ${user.id} failed`, error);
    }
    return user;
  }

  /** ACC-02: a new link; the previous one stops working. */
  async resendVerification(userId: string): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException('Authentication required');
    if (user.emailVerifiedAt !== null) {
      throw new ConflictException('Email is already verified');
    }
    try {
      await this.sendVerification(user);
    } catch (error) {
      this.logger.error(`Verification email to user ${user.id} failed`, error);
      throw new ServiceUnavailableException('The email could not be sent');
    }
  }

  /** ACC-02: opening the link verifies the email. Each link works once. */
  async verifyEmail(token: string): Promise<void> {
    const userId = await this.tokens.consume(token, 'EMAIL_VERIFICATION');
    if (!userId) throw new BadRequestException(INVALID_LINK);
    await this.users.markEmailVerified(userId);
  }

  /**
   * ACC-07: emails a reset link to an active account. The caller always gets
   * the same answer, and the work runs after the response so its timing does
   * not reveal whether the email exists either.
   */
  requestPasswordReset(email: string): void {
    void this.sendPasswordReset(email).catch((error: unknown) =>
      this.logger.error('Password reset email failed', error),
    );
  }

  /**
   * ACC-07: sets the new password with a link that is at most 30 minutes old,
   * not used before and not replaced by a newer request. Every session of the
   * account is signed out, and the failed-login count and lock are cleared.
   */
  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const userId = await this.tokens.consume(dto.token, 'PASSWORD_RESET');
    if (!userId) throw new BadRequestException(INVALID_LINK);
    await this.users.setPassword(userId, await hashPassword(dto.newPassword), {
      mustChangePassword: false,
    });
    await this.sessions.revokeAllForUser(userId);
  }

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
      // Wrong current passwords count toward the ACC-05 lock, so a stolen
      // session cannot guess the password without limit. On the fifth the
      // account is locked for 15 minutes and every session is signed out.
      if (await this.users.recordFailedLogin(userId)) {
        await this.sessions.revokeAllForUser(userId);
        throw this.lockedException();
      }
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

  private async sendVerification(user: UserDocument): Promise<void> {
    const token = await this.tokens.issue(user.id, 'EMAIL_VERIFICATION');
    await this.mailer.send({
      to: user.email,
      subject: 'Verify your email',
      text: [
        `Hello ${user.name},`,
        '',
        'Open this link to verify your email. It works once and expires in 24 hours:',
        this.link('verify-email', token),
        '',
        'You can book flights and hotels after verifying.',
      ].join('\n'),
    });
  }

  private async sendPasswordReset(email: string): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user || user.status !== AccountStatus.ACTIVE) return;
    const token = await this.tokens.issue(user.id, 'PASSWORD_RESET');
    await this.mailer.send({
      to: user.email,
      subject: 'Reset your password',
      text: [
        `Hello ${user.name},`,
        '',
        'Open this link to choose a new password. It works once and expires in 30 minutes:',
        this.link('reset-password', token),
        '',
        'If you did not ask for this, ignore this email.',
      ].join('\n'),
    });
  }

  /** The frontend page that reads the token and calls the API. */
  private link(page: string, token: string): string {
    const origin = this.config.get<string>('CLIENT_ORIGIN') ?? '';
    return `${origin.replace(/\/+$/, '')}/${page}?token=${token}`;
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
