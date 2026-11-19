import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BlogModule } from '../blog/blog.module';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { HotelReviewsService } from '../hotel-bookings/hotel-reviews.service';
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
    MongooseModule.forFeature([{ name: Report.name, schema: ReportSchema }]),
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
