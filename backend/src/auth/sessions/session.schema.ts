import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Session {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId!: Types.ObjectId;

  /** SHA-256 of the refresh token; the token itself is never stored. */
  @Prop({ required: true, index: true })
  refreshTokenHash!: string;

  @Prop({ required: true })
  lastActivityAt!: Date;

  @Prop({ type: Date, default: null })
  revokedAt!: Date | null;

  /** lastActivityAt + 30 minutes. MongoDB also removes the row via TTL. */
  @Prop({ required: true, index: { expires: 0 } })
  expiresAt!: Date;
}

export type SessionDocument = HydratedDocument<Session>;
export const SessionSchema = SchemaFactory.createForClass(Session);
