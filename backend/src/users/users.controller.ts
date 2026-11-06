import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Res,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Response } from 'express';
import { clearAuthCookies } from '../auth/cookies';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { CurrentUserDto, toCurrentUser } from './dto/current-user.dto';
import { DeactivateAccountDto } from './dto/deactivate-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { Role } from './user.enums';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiCookieAuth()
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'Get own account (ACC-11)' })
  @ApiOkResponse({ type: CurrentUserDto })
  get(@CurrentUser() user: AuthenticatedUser): CurrentUserDto {
    const { sessionId: _sessionId, ...currentUser } = user;
    return currentUser;
  }

  @Patch()
  @ApiOperation({
    summary: 'Edit name, phone and preferred currency (ACC-09)',
  })
  @ApiOkResponse({ type: CurrentUserDto })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<CurrentUserDto> {
    return toCurrentUser(await this.users.updateProfile(user.id, dto));
  }

  @Delete()
  @Roles(Role.USER)
  @HttpCode(204)
  @ApiOperation({ summary: 'Deactivate own account (ACC-12)' })
  async deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() _dto: DeactivateAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.users.deactivateSelf(user.id);
    clearAuthCookies(res);
  }
}
