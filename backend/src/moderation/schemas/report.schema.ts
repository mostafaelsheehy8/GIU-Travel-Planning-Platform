import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { MAX_REPORT_REASON_LENGTH } from '../../blog/blog.constants';
import { User } from '../../users/schemas/user.schema';
import { ReportStatus } from '../moderation.enums';
import { CONTENT_TYPES, ContentType } from '../moderation.ports';

@Schema({ collection: 'reports', timestamps: true })
export class Report {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: User.name,
    required: true,
    index: true,
  })
  reporterId!: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(CONTENT_TYPES),
    required: true,
  })
  targetType!: ContentType;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  targetId!: Types.ObjectId;

  /** GEN-09: why the content is reported. */
  @Prop({ required: true, trim: true, maxlength: MAX_REPORT_REASON_LENGTH })
  reason!: string;

  @Prop({
    type: String,
    enum: Object.values(ReportStatus),
    default: ReportStatus.OPEN,
  })
  status!: ReportStatus;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: User.name, default: null })
  resolvedBy!: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  resolvedAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export type ReportDocument = HydratedDocument<Report>;
export const ReportSchema = SchemaFactory.createForClass(Report);

/** GEN-09: a user reports an item at most once, even with simultaneous requests. */
ReportSchema.index(
  { reporterId: 1, targetType: 1, targetId: 1 },
  { unique: true },
);
/** The admin list shows open reports, oldest first (GEN-10). */
ReportSchema.index({ status: 1, createdAt: 1 });
/** Closing the other open reports of an item. */
ReportSchema.index({ targetType: 1, targetId: 1, status: 1 });
