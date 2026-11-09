import { ApiProperty } from '@nestjs/swagger';
import {
  AUDIT_TARGET_TYPES,
  type AuditTargetType,
} from '../schemas/audit-log.schema';

class AuditActorDto {
  id!: string;
  name!: string;
  email!: string;
}

export class AuditLogDto {
  id!: string;
  action!: string;

  @ApiProperty({ enum: AUDIT_TARGET_TYPES })
  targetType!: AuditTargetType;

  targetId!: string;

  /** Null if the admin account no longer exists. */
  @ApiProperty({ type: AuditActorDto, nullable: true })
  actor!: AuditActorDto | null;

  createdAt!: Date;
}

export class AuditLogsPageDto {
  data!: AuditLogDto[];
  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;
}
