import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, isValidObjectId, Model } from 'mongoose';
import { RegisterDto } from '../auth/dto/auth.dto';
import { hashPassword } from '../auth/password';
import { SessionsService } from '../auth/sessions/sessions.service';
import {
  BOOKING_ACTIVITY,
  BookingActivity,
  CURRENCY_CATALOG,
  CurrencyCatalog,
} from '../integration/integration.ports';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ProviderAssignment, User, UserDocument } from './schemas/user.schema';
import { AccountStatus, ProviderType, Role } from './user.enums';

export const MAX_FAILED_LOGINS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number })?.code === 11000;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly sessions: SessionsService,
    @Inject(CURRENCY_CATALOG) private readonly currencies: CurrencyCatalog,
    @Inject(BOOKING_ACTIVITY) private readonly bookings: BookingActivity,
  ) {}

  findById(id: string): Promise<UserDocument | null> {
    return this.users.findById(id);
  }

  findByIdWithPassword(id: string): Promise<UserDocument | null> {
    return this.users.findById(id).select('+passwordHash');
  }

  findByEmail(email: string): Promise<UserDocument | null> {
    return this.users.findOne({ email: email.trim().toLowerCase() });
  }

  /** ACC-02: returns false if the account was already verified. */
  async markEmailVerified(id: string): Promise<boolean> {
    const changed = await this.users.updateOne(
      { _id: id, emailVerifiedAt: null },
      { emailVerifiedAt: new Date() },
    );
    return changed.modifiedCount === 1;
  }

  findByEmailWithPassword(email: string): Promise<UserDocument | null> {
    return this.users.findOne({ email }).select('+passwordHash');
  }

  async register(dto: RegisterDto): Promise<UserDocument> {
    return this.createAccount({
      name: dto.name,
      email: dto.email,
      passwordHash: await hashPassword(dto.password),
      role: Role.USER,
      consentAcceptedAt: new Date(),
      // ACC-02: booking stays blocked until the emailed link is opened.
      emailVerifiedAt: null,
    });
  }

  /** Temporary password: the moderator must replace it at first login (ACC-13). */
  async createModerator(input: {
    name: string;
    email: string;
    temporaryPassword: string;
    role: Role;
    assignedProvider: ProviderAssignment;
  }): Promise<UserDocument> {
    return this.createAccount({
      name: input.name,
      email: input.email,
      passwordHash: await hashPassword(input.temporaryPassword),
      role: input.role,
      mustChangePassword: true,
      assignedProvider: input.assignedProvider,
    });
  }

  /** ACC-18: idempotent, and the only way an admin account can be created. */
  async seedAdmin(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<'created' | 'exists'> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.users.findOne({ email });
    if (existing && existing.role !== Role.ADMIN) {
      throw new ConflictException(`${email} belongs to a non-admin account`);
    }
    if (existing) return 'exists';
    await this.createAccount({
      name: input.name,
      email,
      passwordHash: await hashPassword(input.password),
      role: Role.ADMIN,
    });
    return 'created';
  }

  /** Returns true when this failure locked the account (ACC-05). */
  async recordFailedLogin(id: string): Promise<boolean> {
    // A lock that has run out starts a fresh count.
    await this.users.updateOne(
      { _id: id, lockedUntil: { $ne: null, $lte: new Date() } },
      { failedLoginAttempts: 0, lockedUntil: null },
    );
    const user = await this.users.findByIdAndUpdate(
      id,
      { $inc: { failedLoginAttempts: 1 } },
      { new: true },
    );
    if (!user || user.failedLoginAttempts < MAX_FAILED_LOGINS) return false;

    await this.users.updateOne(
      { _id: id },
      { lockedUntil: new Date(Date.now() + LOCK_DURATION_MS) },
    );
    return true;
  }

  async resetLoginFailures(id: string): Promise<void> {
    await this.users.updateOne(
      { _id: id },
      { failedLoginAttempts: 0, lockedUntil: null },
    );
  }

  async setPassword(
    id: string,
    passwordHash: string,
    options: { mustChangePassword: boolean },
  ): Promise<void> {
    await this.users.updateOne(
      { _id: id },
      {
        passwordHash,
        mustChangePassword: options.mustChangePassword,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    );
  }

  async updateProfile(
    id: string,
    dto: UpdateProfileDto,
  ): Promise<UserDocument> {
    if (
      dto.preferredCurrency &&
      !(await this.currencies.isSupported(dto.preferredCurrency))
    ) {
      // With `details`, the frontend shows it under the currency field (GEN-02).
      throw new BadRequestException({
        statusCode: 400,
        message: 'preferredCurrency is not supported',
        error: 'Bad Request',
        details: [
          {
            field: 'preferredCurrency',
            messages: ['preferredCurrency is not supported'],
          },
        ],
      });
    }
    const { phone, ...rest } = dto;
    const update =
      phone === ''
        ? { $set: rest, $unset: { phone: 1 } }
        : { $set: phone === undefined ? rest : { ...rest, phone } };
    const user = await this.users.findByIdAndUpdate(id, update, { new: true });
    if (!user) throw new NotFoundException('Account not found');
    return user;
  }

  /** ACC-12. Other modules hide this user's content based on the status. */
  async deactivateSelf(id: string): Promise<void> {
    if (await this.bookings.hasUpcomingConfirmedBookings(id)) {
      throw new ConflictException(
        'Account cannot be deactivated while it has upcoming confirmed bookings',
      );
    }
    // A hold could still be paid after deactivation, so it blocks too.
    if (await this.bookings.hasLiveHolds?.(id)) {
      throw new ConflictException(
        'Account cannot be deactivated while a booking is awaiting payment; pay for it, cancel it or wait for the hold to expire',
      );
    }
    await this.users.updateOne(
      { _id: id },
      { status: AccountStatus.DEACTIVATED },
    );
    await this.sessions.revokeAllForUser(id);
  }

  /** Member 6 uses this to notify a provider's moderators (ACC-15, GEN-01). */
  async findModeratorIdsForProvider(
    type: ProviderType,
    providerId: string,
  ): Promise<string[]> {
    const moderators = await this.users
      .find({
        'assignedProvider.type': type,
        'assignedProvider.id': providerId,
      })
      .select('_id');
    return moderators.map((moderator) => moderator.id);
  }

  /**
   * GEN-01-B (Member 6): who gets the email copy of a notification. Deactivated
   * accounts get none; suspended ones do, like their in-app notifications.
   */
  async findEmailRecipients(
    ids: string[],
  ): Promise<{ id: string; email: string; name: string }[]> {
    const valid = ids.filter((id) => isValidObjectId(id));
    if (valid.length === 0) return [];
    const users = await this.users
      .find({ _id: { $in: valid }, status: { $ne: AccountStatus.DEACTIVATED } })
      .select('email name');
    return users.map((user) => ({
      id: user.id,
      email: user.email,
      name: user.name,
    }));
  }

  /** Moves an account between statuses; null if it is not in the expected one. */
  async transitionStatus(
    id: string,
    from: AccountStatus,
    to: AccountStatus,
  ): Promise<UserDocument | null> {
    return this.users.findOneAndUpdate(
      { _id: id, status: from },
      { status: to },
      { new: true },
    );
  }

  /** ACC-17: account names by id. Unknown or malformed ids are left out. */
  async findNames(ids: string[]): Promise<Map<string, string>> {
    const valid = [...new Set(ids)].filter((id) => isValidObjectId(id));
    if (valid.length === 0) return new Map();
    const users = await this.users.find({ _id: { $in: valid } }).select('name');
    return new Map(users.map((user) => [user.id as string, user.name]));
  }

  async list(
    filter: FilterQuery<User>,
    page: number,
    pageSize: number,
  ): Promise<{ rows: UserDocument[]; total: number }> {
    const [rows, total] = await Promise.all([
      this.users
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize),
      this.users.countDocuments(filter),
    ]);
    return { rows, total };
  }

  private async createAccount(data: Partial<User>): Promise<UserDocument> {
    try {
      return await this.users.create(data);
    } catch (error) {
      if (isDuplicateKey(error)) {
        // The same shape as a validation error, so the form can show it
        // inline under the email field (ACC-01).
        throw new ConflictException({
          statusCode: 409,
          message: 'Email is already registered',
          error: 'Conflict',
          details: [
            { field: 'email', messages: ['Email is already registered'] },
          ],
        });
      }
      throw error;
    }
  }
}
