import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { BlogModule } from './blog/blog.module';
import { ModerationModule } from './moderation/moderation.module';
import { FavouritesModule } from './favourites/favourites.module';
import { FlightsModule } from './flights/flights.module';
import { FlightBookingsModule } from './flight-bookings/flight-bookings.module';
import { HotelBookingsModule } from './hotel-bookings/hotel-bookings.module';
import { HotelsModule } from './hotels/hotels.module';
import { IntegrationModule } from './integration/integration.module';
import { ItinerariesModule } from './itineraries/itineraries.module';
import { PaymentsModule } from './payments/payments.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Registered once for the whole app; modules only add @Cron/@Interval jobs.
    ScheduleModule.forRoot(),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const uri = config.get<string>('MONGODB_URI');
        if (!uri) {
          throw new Error(
            'MONGODB_URI is required. Copy .env.example to .env and configure MongoDB Atlas.',
          );
        }
        return { uri };
      },
    }),
    IntegrationModule,
    UsersModule,
    AuthModule,
    AdminModule,
    FlightsModule,
    FlightBookingsModule,
    HotelsModule,
    HotelBookingsModule,
    ItinerariesModule,
    PaymentsModule,
    BlogModule,
    ModerationModule,
    FavouritesModule,
  ],
})
export class AppModule {}
