import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsOmittable } from '../../common/validation';
import { MAX_REVIEW_LENGTH } from '../schemas/hotel-review.schema';

/** HTL-23: one rating (1-5) and an optional review per Completed stay. */
export class CreateHotelReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5, example: 4 })
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiPropertyOptional({
    maxLength: MAX_REVIEW_LENGTH,
    description: 'Optional; blank text counts as no review text',
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_REVIEW_LENGTH)
  text?: string;
}

/**
 * HTL-23: edit the rating and/or the text. Fields left out are unchanged;
 * null is rejected; blank text removes the review text.
 */
export class UpdateHotelReviewDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOmittable()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional({ maxLength: MAX_REVIEW_LENGTH })
  @IsOmittable()
  @IsString()
  @MaxLength(MAX_REVIEW_LENGTH)
  text?: string;
}

/**
 * HTL-26: the hotel moderator's reply, for posting or editing it. Unlike
 * review text, a blank reply is rejected (400); delete the reply instead.
 */
export class ReviewReplyDto {
  @ApiProperty({ maxLength: MAX_REVIEW_LENGTH, example: 'Thank you!' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'text must not be blank' })
  @MaxLength(MAX_REVIEW_LENGTH)
  text!: string;
}

/** HTL-26: the hotel's reply as shown with the review. */
export class ReviewReplyViewDto {
  @ApiProperty()
  text!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

/** ACC-12: a deactivated author shows as "Deleted user"; never an email. */
export class ReviewAuthorDto {
  @ApiProperty({ type: String, nullable: true })
  id!: string | null;

  @ApiProperty({ example: 'Sara Ali' })
  name!: string;
}

export class HotelReviewDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  hotelId!: string;

  @ApiProperty({ type: ReviewAuthorDto })
  author!: ReviewAuthorDto;

  @ApiProperty({ minimum: 1, maximum: 5 })
  rating!: number;

  @ApiProperty({ type: String, nullable: true })
  text!: string | null;

  @ApiProperty({
    description:
      'Hidden by an admin (GEN-10): only its author and admins see it, and it ' +
      'is not counted in the average',
  })
  hidden!: boolean;

  @ApiProperty({
    type: ReviewReplyViewDto,
    nullable: true,
    description: "The hotel moderator's reply (HTL-26); null if none",
  })
  reply!: ReviewReplyViewDto | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

/** The author's own review, with the reservation it belongs to. */
export class MyHotelReviewDto extends HotelReviewDto {
  @ApiProperty()
  reservationId!: string;
}

/** HTL-24: the hotel's rating summary and one page of reviews. */
export class HotelReviewsPageDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 4.3,
    description:
      'Average of visible reviews, 1 decimal place; null when there are none',
  })
  averageRating!: number | null;

  @ApiProperty({ description: 'Number of visible reviews' })
  ratingCount!: number;

  @ApiProperty({ type: [HotelReviewDto], description: 'Newest first' })
  data!: HotelReviewDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 10 })
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}
