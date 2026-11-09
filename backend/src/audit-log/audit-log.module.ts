import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogController } from './audit-log.controller';
import { AuditLogService } from './audit-log.service';
import { AuditLogEntry, AuditLogSchema } from './schemas/audit-log.schema';

/** GEN-07 (Member 6). Others record entries through the AUDIT_LOG token. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AuditLogEntry.name, schema: AuditLogSchema },
    ]),
  ],
  controllers: [AuditLogController],
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditLogModule {}
