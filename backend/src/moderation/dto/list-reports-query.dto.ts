import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { IsOmittable } from '../../common/validation';
import { ReportStatus } from '../moderation.enums';
import { CONTENT_TYPES, ContentType } from '../moderation.ports';

/** Query string for the admin report list (GEN-10). */
export class ListReportsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    enum: ReportStatus,
    default: ReportStatus.OPEN,
    description: 'Which reports to list. Open reports by default.',
  })
  @IsOmittable()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @ApiPropertyOptional({ enum: Object.values(CONTENT_TYPES) })
  @IsOmittable()
  @IsEnum(CONTENT_TYPES)
  type?: ContentType;
}
