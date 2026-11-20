import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../../users/users.service';
import { toCurrentUser } from '../../users/dto/current-user.dto';
import { AccountStatus } from '../../users/user.enums';
import { ACCESS_COOKIE } from '../cookies';
import {
  ALLOW_PENDING_PASSWORD_KEY,
  AuthenticatedUser,
  IS_PUBLIC_KEY,
  OPTIONAL_AUTH_KEY,
  REQUIRE_VERIFIED_EMAIL_KEY,
} from '../decorators';
import { SessionsService } from '../sessions/sessions.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly sessions: SessionsService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const token = request.cookies?.[ACCESS_COOKIE];

    if (this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH_KEY, targets)) {
      const viewer = await this.authenticateOrGuest(token);
      // A temporary password grants nothing beyond a guest until it is changed.
      if (viewer && !viewer.mustChangePassword) request.user = viewer;
      return true;
    }

    const user = await this.authenticate(token);

    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_PENDING_PASSWORD_KEY,
      targets,
    );
    if (user.mustChangePassword && !allowed) {
      throw new ForbiddenException('Password change required');
    }
    if (
      !user.emailVerified &&
      this.reflector.getAllAndOverride<boolean>(
        REQUIRE_VERIFIED_EMAIL_KEY,
        targets,
      )
    ) {
      throw new ForbiddenException('Email not verified');
    }

    request.user = user;
    return true;
  }

  private async authenticateOrGuest(
    token?: string,
  ): Promise<AuthenticatedUser | undefined> {
    try {
      return await this.authenticate(token);
    } catch (error) {
      if (error instanceof UnauthorizedException) return undefined;
      throw error;
    }
  }

  private async authenticate(token?: string): Promise<AuthenticatedUser> {
    const unauthorized = new UnauthorizedException('Authentication required');
    if (!token) throw unauthorized;

    let payload: { sub: string; sid: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw unauthorized;
    }

    const session = await this.sessions.touch(payload.sid);
    if (!session) throw unauthorized;

    const user = await this.users.findById(payload.sub);
    if (!user || user.status !== AccountStatus.ACTIVE) throw unauthorized;

    return { ...toCurrentUser(user), sessionId: session.id };
  }
}
