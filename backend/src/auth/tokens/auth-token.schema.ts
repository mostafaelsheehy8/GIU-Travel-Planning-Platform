import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export const AUTH_TOKEN_TYPES = [
  'EMAIL_VERIFICATION',
  'PASSWORD_RESET',
] as const;
export type AuthTokenType = (typeof AUTH_TOKEN_TYPES)[number];

/** A one-time link token (ACC-02, ACC-07). */
@Schema({ timestamps: true, collection: 'auth_tokens' })
export class AuthToken {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId!: Types.ObjectId;

  @Prop({ type: String, enum: AUTH_TOKEN_TYPES, required: true })
  type!: AuthTokenType;

  /** SHA-256 of the token; the token itself is only in the emailed link. */
  @Prop({ required: true, unique: true })
  tokenHash!: string;

  /** MongoDB also removes the row via TTL once it has expired. */
  @Prop({ required: true, index: { expires: 0 } })
  expiresAt!: Date;
}

export type AuthTokenDocument = HydratedDocument<AuthToken>;
export const AuthTokenSchema = SchemaFactory.createForClass(AuthToken);
