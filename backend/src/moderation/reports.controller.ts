import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { Role } from '../users/user.enums';
import { CreateReportDto } from './dto/create-report.dto';
import { ReportDto } from './dto/report-response.dto';
import { ReportsService } from './reports.service';

@ApiTags('Moderation')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @Roles(Role.USER)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Report a post, comment, review or itinerary (GEN-09)',
    description:
      'Needs a reason (1 to 500 characters). Each user can report an item once. Only content the user could open can be reported; anything else gives 404.',
  })
  @ApiCreatedResponse({ type: ReportDto })
  @ApiErrors({
    400: 'A field failed validation',
    401: NOT_LOGGED_IN,
    403: 'Not a registered user (USER role required)',
    404: 'The content does not exist or is not visible',
    409: 'You already reported this item',
    501: 'Reviews or itineraries are not connected yet',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateReportDto,
  ): Promise<ReportDto> {
    return this.reports.create(user, dto);
  }
}
