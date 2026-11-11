import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BlogModule } from '../blog/blog.module';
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
  reviewModerationNotConnected,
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
    // Temporary until Members 5 and 7 have their modules on develop; see
    // moderation.ports.ts for the one-line change that connects each.
    { provide: REVIEW_MODERATION, useValue: reviewModerationNotConnected },
        {
      provide: ITINERARY_MODERATION,
      useFactory: (itineraries: ItinerariesService) =>
        toModerationTarget(itineraries),
      inject: [ItinerariesService],
    },
  ],
})
export class ModerationModule {}
