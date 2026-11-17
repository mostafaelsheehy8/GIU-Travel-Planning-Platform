import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { ReportAction } from '../moderation.enums';

export class ResolveReportDto {
  @ApiProperty({
    enum: ReportAction,
    description:
      'dismiss keeps the content; hide makes it visible only to its author and admins; delete removes it.',
  })
  @IsEnum(ReportAction)
  action!: ReportAction;
}
