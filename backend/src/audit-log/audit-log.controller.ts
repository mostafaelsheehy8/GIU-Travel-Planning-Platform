import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import { ApiErrors, NOT_ADMIN, NOT_LOGGED_IN } from '../common/api-errors';
import { PageQueryDto } from '../common/pagination';
import { Role } from '../users/user.enums';
import { AuditLogService } from './audit-log.service';
import { AuditLogsPageDto } from './dto/audit-log.dto';

/**
 * GEN-07. Its own controller on admin/audit-logs, agreed with Member 1, so it
 * does not share AdminController.
 */
@ApiTags('Administration')
@ApiCookieAuth()
@Roles(Role.ADMIN)
@Controller('admin/audit-logs')
export class AuditLogController {
  constructor(private readonly auditLog: AuditLogService) {}

  @Get()
  @ApiOperation({ summary: 'List admin actions, newest first (GEN-07)' })
  @ApiOkResponse({ type: AuditLogsPageDto })
  @ApiErrors({ 400: 'Invalid page', 401: NOT_LOGGED_IN, 403: NOT_ADMIN })
  list(@Query() query: PageQueryDto): Promise<AuditLogsPageDto> {
    return this.auditLog.list(query.page);
  }
}
