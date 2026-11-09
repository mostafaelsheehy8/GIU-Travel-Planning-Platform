import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Page, pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { AuditEntry, AuditLog } from '../integration/integration.ports';
import { AuditLogDto } from './dto/audit-log.dto';
import { AuditLogEntry } from './schemas/audit-log.schema';

interface PopulatedActor {
  _id: Types.ObjectId;
  name: string;
  email: string;
}

/** GEN-07. Implements the AuditLog port that admin actions call. */
@Injectable()
export class AuditLogService implements AuditLog {
  constructor(
    @InjectModel(AuditLogEntry.name)
    private readonly entries: Model<AuditLogEntry>,
  ) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.entries.create(entry);
  }

  /** Newest first, with the acting admin's name and email. */
  async list(page: number): Promise<Page<AuditLogDto>> {
    const [rows, total] = await Promise.all([
      this.entries
        .find()
        .sort({ createdAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE)
        .populate<{ actorId: PopulatedActor | null }>('actorId', 'name email')
        .lean(),
      this.entries.estimatedDocumentCount(),
    ]);
    const data = rows.map((row) => ({
      id: row._id.toString(),
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      actor: row.actorId
        ? {
            id: row.actorId._id.toString(),
            name: row.actorId.name,
            email: row.actorId.email,
          }
        : null,
      createdAt: row.createdAt,
    }));
    return toPage(data, total, page);
  }
}
