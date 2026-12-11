import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BlogModule } from '../blog/blog.module';
import {
  BlogComment,
  BlogCommentSchema,
} from '../blog/schemas/blog-comment.schema';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { HotelReviewsService } from '../hotel-bookings/hotel-reviews.service';
import {
  HotelReview,
  HotelReviewSchema,
} from '../hotel-bookings/schemas/hotel-review.schema';
import { ItinerariesModule } from '../itineraries/itineraries.module';
import { ItinerariesService } from '../itineraries/itineraries.service';
import { UsersModule } from '../users/users.module';
import { AdminContentController } from './admin-content.controller';
import { AdminModerationService } from './admin-moderation.service';
import { AdminReportsController } from './admin-reports.controller';
import { CommentModerationTarget } from './comment-moderation.target';
import { ContentModerationService } from './content-moderation.service';
import {
  ITINERARY_MODERATION,
  REVIEW_MODERATION,
  toModerationTarget,
} from './moderation.ports';
import { PostModerationTarget } from './post-moderation.target';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { Report, ReportSchema } from './schemas/report.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Report.name, schema: ReportSchema },
      // Read only, for the link to a reported comment's post or review's hotel.
      { name: BlogComment.name, schema: BlogCommentSchema },
      { name: HotelReview.name, schema: HotelReviewSchema },
    ]),
    UsersModule,
    BlogModule,
    ItinerariesModule,
    HotelBookingsModule,
  ],
  controllers: [
    ReportsController,
    AdminReportsController,
    AdminContentController,
  ],
  providers: [
    ReportsService,
    ContentModerationService,
    AdminModerationService,
    PostModerationTarget,
    CommentModerationTarget,

    {
      provide: REVIEW_MODERATION,
      useFactory: (reviews: HotelReviewsService) => toModerationTarget(reviews),
      inject: [HotelReviewsService],
    },
    {
      provide: ITINERARY_MODERATION,
      useFactory: (itineraries: ItinerariesService) =>
        toModerationTarget(itineraries),
      inject: [ItinerariesService],
    },
  ],
})
export class ModerationModule {}
