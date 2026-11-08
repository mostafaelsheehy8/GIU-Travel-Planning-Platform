import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { BlogModule } from './blog/blog.module';
import { FlightsModule } from './flights/flights.module';
import { IntegrationModule } from './integration/integration.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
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
    BlogModule,
  ],
})
export class AppModule {}
