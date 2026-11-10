import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_ADMIN, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import { AdminModerationService } from './admin-moderation.service';
import { ListReportsQueryDto } from './dto/list-reports-query.dto';
import { AdminReportDto, AdminReportsPageDto } from './dto/report-response.dto';
import { ResolveReportDto } from './dto/resolve-report.dto';
import { ReportsService } from './reports.service';

@ApiTags('Administration')
@ApiCookieAuth()
@Roles(Role.ADMIN)
@Controller('admin/reports')
export class AdminReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly moderation: AdminModerationService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List reports, open ones first by default (GEN-09, GEN-10)',
    description:
      'Oldest first, 10 per page. Filter with status (OPEN, DISMISSED, HIDDEN, DELETED) and type (post, comment, review, itinerary).',
  })
  @ApiOkResponse({ type: AdminReportsPageDto })
  @ApiErrors({
    400: 'Invalid page, status or type',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
  })
  list(@Query() query: ListReportsQueryDto): Promise<AdminReportsPageDto> {
    return this.reports.list(query);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Resolve an open report (GEN-10)',
    description:
      'Dismiss it, hide the content, or delete the content. Hiding or deleting also resolves every other open report about the same content. Hides and deletes are written to the audit log.',
  })
  @ApiOkResponse({ type: AdminReportDto })
  @ApiErrors({
    400: 'Invalid id or action',
    401: NOT_LOGGED_IN,
    403: NOT_ADMIN,
    404: 'Report not found, or its content no longer exists',
    409: 'The report was already resolved',
    501: 'Reviews or itineraries are not connected yet',
  })
  resolve(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseObjectIdStringPipe) id: string,
    @Body() dto: ResolveReportDto,
  ): Promise<AdminReportDto> {
    return this.moderation.resolveReport(admin, id, dto.action);
  }
}
