import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { IsOmittable } from '../../common/validation';

/** Query string for every paginated blog list. */
export class PageQueryDto {
  @ApiPropertyOptional({
    minimum: 1,
    default: 1,
    description: 'Page number, starting at 1. The page size is 10.',
  })
  @IsOmittable()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}
