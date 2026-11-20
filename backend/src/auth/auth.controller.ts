import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { CurrentUserDto, toCurrentUser } from '../users/dto/current-user.dto';
import { AuthService } from './auth.service';
import { clearAuthCookies, REFRESH_COOKIE, setAuthCookies } from './cookies';
import {
  AllowPendingPasswordChange,
  AuthenticatedUser,
  CurrentUser,
  Public,
} from './decorators';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';
import { SessionsService } from './sessions/sessions.service';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
  ) {}

  @Public()
  @Post('register')
  @ApiOperation({
    summary: 'Register a new user (ACC-01, ACC-02)',
    description:
      'Also emails a verification link (24 hours, single use). Booking is ' +
      'blocked with 403 until the email is verified.',
  })
  @ApiCreatedResponse({ type: CurrentUserDto })
  @ApiErrors({
    400: 'Invalid email, weak password or missing consent',
    409: 'Email is already registered',
  })
  async register(@Body() dto: RegisterDto): Promise<CurrentUserDto> {
    return toCurrentUser(await this.auth.register(dto));
  }

  @Public()
  @Post('verify-email')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Verify the email with the emailed link (ACC-02)',
    description:
      'Send the token from the link. Each link works once, for 24 hours, and ' +
      'a newer link replaces it.',
  })
  @ApiNoContentResponse({ description: 'Email verified' })
  @ApiErrors({ 400: 'The link is invalid, already used or expired' })
  verifyEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    return this.auth.verifyEmail(dto.token);
  }

  @Post('resend-verification')
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Email a new verification link (ACC-02)',
    description: 'The previous link stops working.',
  })
  @ApiNoContentResponse({ description: 'Verification email sent' })
  @ApiErrors({
    401: NOT_LOGGED_IN,
    409: 'Email is already verified',
    503: 'The email could not be sent',
  })
  resendVerification(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.auth.resendVerification(user.id);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Email a password reset link (ACC-07)',
    description:
      'The same answer is returned whether or not the email belongs to an ' +
      'account. An active account receives a link that works once and ' +
      'expires after 30 minutes; a newer request replaces it.',
  })
  @ApiAcceptedResponse({
    schema: {
      example: {
        message:
          'If an account exists for this email, a reset link has been sent.',
      },
    },
  })
  @ApiErrors({ 400: 'Invalid email' })
  forgotPassword(@Body() dto: ForgotPasswordDto): { message: string } {
    this.auth.requestPasswordReset(dto.email);
    return {
      message:
        'If an account exists for this email, a reset link has been sent.',
    };
  }

  @Public()
  @Post('reset-password')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Set a new password with the emailed link (ACC-07)',
    description:
      'Every session of the account is signed out, and the failed-login ' +
      'count and lock are cleared.',
  })
  @ApiNoContentResponse({ description: 'Password changed' })
  @ApiErrors({
    400: 'The link is invalid, already used or expired, or the password is weak',
  })
  resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.auth.resetPassword(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Log in and receive auth cookies (ACC-04, ACC-05, ACC-19)',
  })
  @ApiOkResponse({ type: CurrentUserDto })
  @ApiErrors({
    400: 'Invalid request',
    401: 'Invalid email or password',
    403: 'Account suspended',
    423: 'Account locked for 15 minutes after 5 failed attempts',
  })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CurrentUserDto> {
    const { user, tokens } = await this.auth.login(dto);
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    return toCurrentUser(user);
  }

  @Public()
  @Post('refresh')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Rotate auth cookies using the refresh cookie (ACC-19)',
  })
  @ApiNoContentResponse({ description: 'New auth cookies issued' })
  @ApiErrors({ 401: 'Refresh token missing, used, revoked or expired' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const tokens = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]);
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
  }

  /**
   * Public so an expired access token can still end the session: the refresh
   * cookie identifies it, and the cookies are cleared either way.
   */
  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Clear auth cookies and revoke the refresh token (ACC-06)',
  })
  @ApiNoContentResponse({ description: 'Logged out' })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    if (refreshToken) await this.sessions.revokeByRefreshToken(refreshToken);
    clearAuthCookies(res);
  }

  @AllowPendingPasswordChange()
  @Patch('change-password')
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Change own password (ACC-08, ACC-07a, ACC-13)' })
  @ApiNoContentResponse({ description: 'Password changed' })
  @ApiErrors({
    400: 'Wrong current password, or new password is weak or unchanged',
    401: NOT_LOGGED_IN,
  })
  changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    return this.auth.changePassword(user.id, user.sessionId, dto);
  }

  @AllowPendingPasswordChange()
  @Get('me')
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get the current user (ACC-04, ACC-19)' })
  @ApiOkResponse({ type: CurrentUserDto })
  @ApiErrors({ 401: NOT_LOGGED_IN })
  me(@CurrentUser() user: AuthenticatedUser): CurrentUserDto {
    const { sessionId: _sessionId, ...currentUser } = user;
    return currentUser;
  }
}
