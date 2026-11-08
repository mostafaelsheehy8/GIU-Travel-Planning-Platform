import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { loadReferenceData } from '../reference-data/reference-data.loader';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { ReferenceDataService } from '../reference-data/reference-data.service';

/** Only the database and the reference data, so seeding starts nothing else. */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const uri = config.get<string>('MONGODB_URI');
        if (!uri) throw new Error('MONGODB_URI is required in .env');
        return { uri };
      },
    }),
    ReferenceDataModule,
  ],
})
class SeedReferenceModule {}

/**
 * GEN-12 and specification section 5.1: run with `npm run seed:reference`.
 * Safe to run more than once; records are matched on their official IDs.
 */
async function seedReference(): Promise<void> {
  // Check all four files before connecting, so bad data writes nothing.
  const data = loadReferenceData();
  const app = await NestFactory.createApplicationContext(SeedReferenceModule, {
    logger: ['error'],
  });
  try {
    const summary = await app.get(ReferenceDataService).seed(data);
    for (const { collection, total, added, updated } of summary) {
      console.log(
        `${collection}: ${total} in dataset, ${added} added, ${updated} updated`,
      );
    }
  } finally {
    await app.close();
  }
}

seedReference().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
