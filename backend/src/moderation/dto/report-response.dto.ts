import { ApiProperty } from '@nestjs/swagger';
import { PostAuthorDto } from '../../blog/dto/post-response.dto';
import { ReportStatus } from '../moderation.enums';
import { CONTENT_TYPES, ContentType } from '../moderation.ports';

/** What a user gets back after reporting something (GEN-09). */
export class ReportDto {
  id!: string;

  @ApiProperty({ enum: Object.values(CONTENT_TYPES) })
  targetType!: ContentType;

  targetId!: string;
  reason!: string;

  @ApiProperty({ enum: ReportStatus })
  status!: ReportStatus;

  createdAt!: Date;
}

/** One row of the admin report list (GEN-10). */
export class AdminReportDto extends ReportDto {
  @ApiProperty({
    type: PostAuthorDto,
    description:
      'Who reported it. Shown as "Deleted user" when that account is deactivated.',
  })
  reporter!: PostAuthorDto;

  @ApiProperty({ type: Date, nullable: true })
  resolvedAt!: Date | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The admin who resolved it.',
  })
  resolvedBy!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/blog/6650f1c2a1b2c3d4e5f60718',
    description:
      'The frontend page that shows the reported content: the post, the post a comment is on, the hotel a review is on, or the itinerary. Null when the content was deleted or cannot be found.',
  })
  contentPath!: string | null;
}

export class AdminReportsPageDto {
  @ApiProperty({ type: [AdminReportDto] })
  data!: AdminReportDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
