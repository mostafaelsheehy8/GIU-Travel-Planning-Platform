import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../../users/users.service';
import { AccountStatus, Role } from '../../users/user.enums';
import { OPTIONAL_AUTH_KEY } from '../decorators';
import { SessionsService } from '../sessions/sessions.service';
import { JwtAuthGuard } from './jwt-auth.guard';

const activeUser = {
  id: 'u1',
  name: 'User',
  email: 'u@test.local',
  role: Role.USER,
  status: AccountStatus.ACTIVE,
  mustChangePassword: false,
  createdAt: new Date(),
};

function setup(options: { user?: object | null; verifyFails?: boolean } = {}) {
  const reflector = {
    getAllAndOverride: (key: string) => key === OPTIONAL_AUTH_KEY,
  } as unknown as Reflector;
  const jwt = {
    verifyAsync: options.verifyFails
      ? jest.fn().mockRejectedValue(new Error('bad token'))
      : jest.fn().mockResolvedValue({ sub: 'u1', sid: 's1' }),
  } as unknown as JwtService;
  const sessions = {
    touch: jest.fn().mockResolvedValue({ id: 's1' }),
  } as unknown as SessionsService;
  const users = {
    findById: jest
      .fn()
      .mockResolvedValue(
        options.user === undefined ? activeUser : options.user,
      ),
  } as unknown as UsersService;
  return {
    guard: new JwtAuthGuard(reflector, jwt, sessions, users),
    users,
  };
}

function contextWith(cookies: Record<string, string>) {
  const request: { cookies: object; user?: { id: string } } = { cookies };
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard with @OptionalAuth()', () => {
  it('lets a guest through with no user', async () => {
    const { context, request } = contextWith({});
    await expect(setup().guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('attaches the user for a valid session', async () => {
    const { context, request } = contextWith({ access_token: 'token' });
    await expect(setup().guard.canActivate(context)).resolves.toBe(true);
    expect(request.user?.id).toBe('u1');
  });

  it('treats an invalid token as a guest', async () => {
    const { context, request } = contextWith({ access_token: 'bad' });
    const { guard } = setup({ verifyFails: true });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('treats a suspended account as a guest', async () => {
    const { context, request } = contextWith({ access_token: 'token' });
    const { guard } = setup({
      user: { ...activeUser, status: AccountStatus.SUSPENDED },
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('treats a pending temporary password as a guest', async () => {
    const { context, request } = contextWith({ access_token: 'token' });
    const { guard } = setup({
      user: { ...activeUser, mustChangePassword: true },
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('does not hide unexpected failures', async () => {
    const { context } = contextWith({ access_token: 'token' });
    const { guard, users } = setup();
    (users.findById as jest.Mock).mockRejectedValue(new Error('db down'));
    await expect(guard.canActivate(context)).rejects.toThrow('db down');
    await expect(guard.canActivate(context)).rejects.not.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
