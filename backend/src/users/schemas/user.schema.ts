import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { AccountStatus, ProviderType, Role } from '../user.enums';

@Schema({ _id: false })
export class ProviderAssignment {
  @Prop({ type: String, enum: Object.values(ProviderType), required: true })
  type!: ProviderType;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  id!: Types.ObjectId;
}

const ProviderAssignmentSchema =
  SchemaFactory.createForClass(ProviderAssignment);

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  /** Salted argon2id hash (GEN-13). Never selected unless asked for. */
  @Prop({ required: true, select: false })
  passwordHash!: string;

  @Prop({ type: String, enum: Object.values(Role), default: Role.USER })
  role!: Role;

  @Prop({
    type: String,
    enum: Object.values(AccountStatus),
    default: AccountStatus.ACTIVE,
    index: true,
  })
  status!: AccountStatus;

  @Prop()
  phone?: string;

  @Prop()
  preferredCurrency?: string;

  /** Set when a guest gives the ACC-01 terms-and-privacy consent. */
  @Prop()
  consentAcceptedAt?: Date;

  /**
   * ACC-02: null for a self-registered user who has not opened the
   * verification link yet. Missing (undefined) for accounts created before
   * ACC-02 and for admins and moderators, who count as verified.
   */
  @Prop({ type: Date })
  emailVerifiedAt?: Date | null;

  /** Temporary password in use (ACC-07a, ACC-13). */
  @Prop({ default: false })
  mustChangePassword!: boolean;

  @Prop({ default: 0 })
  failedLoginAttempts!: number;

  @Prop({ type: Date, default: null })
  lockedUntil!: Date | null;

  /** Moderators only: the one hotel or airline they manage (ACC-13). */
  @Prop({ type: ProviderAssignmentSchema })
  assignedProvider?: ProviderAssignment;

  createdAt!: Date;
  updatedAt!: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);
