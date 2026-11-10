import { Module } from '@nestjs/common';
import { UploadsService } from './uploads.service';

/**
 * GEN-08 (Member 6). Re-exported by the global IntegrationModule, so other
 * modules inject UploadsService without importing this module.
 */
@Module({
  providers: [UploadsService],
  exports: [UploadsService],
})
export class UploadsModule {}
