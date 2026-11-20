import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FilterQuery, Types } from 'mongoose';
import { hashPassword } from '../auth/password';
import { MAILER, Mailer } from '../mail/mail.port';
import { SessionsService } from '../auth/sessions/sessions.service';
import {
  ADMIN_BOOKINGS,
  AUDIT_LOG,
  AdminBookingRow,
  AdminBookingsSource,
  AuditLog,
  NOTIFICATIONS,
  Notifications,
  PROVIDER_DIRECTORY,
  PROVIDER_NAMES,
  ProviderDirectory,
  ProviderNames,
} from '../integration/integration.ports';
import { User, UserDocument } from '../users/schemas/user.schema';
import { AccountStatus, ProviderType, Role } from '../users/user.enums';
import { UsersService } from '../users/users.service';
import {
  AccountsPageDto,
  CreateModeratorDto,
  ListAccountsQueryDto,
  ListBookingsQueryDto,
} from './dto/admin.dto';

/** GEN-05: every list uses a page size of 10. */
const PAGE_SIZE = 10;

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pageMeta(page: number, total: number) {
  return {
    page,
    pageSize: PAGE_SIZE,
    total,
    totalPages: Math.ceil(total / PAGE_SIZE),
  };
}

/**
 * ACC-17: `to=2026-02-01` arrives as midnight at the start of that day. Flights
 * compare a departure time, so the whole day is included by moving a date-only
 * value to its last millisecond. Hotels compare the date part, which stays the
 * same. A value with a time is kept as sent.
 */
export function endOfDayIfDateOnly(to: Date): Date {
  const midnight =
    to.getUTCHours() === 0 &&
    to.getUTCMinutes() === 0 &&
    to.getUTCSeconds() === 0 &&
    to.getUTCMilliseconds() === 0;
  return midnight ? new Date(to.getTime() + 24 * 60 * 60 * 1000 - 1) : to;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    @Inject(PROVIDER_DIRECTORY) private readonly providers: ProviderDirectory,
    @Inject(ADMIN_BOOKINGS) private readonly bookings: AdminBookingsSource,
    @Inject(NOTIFICATIONS) private readonly notifications: Notifications,
    @Inject(AUDIT_LOG) private readonly audit: AuditLog,
    @Inject(PROVIDER_NAMES) private readonly names: ProviderNames,
    @Optional() @Inject(MAILER) private readonly mailer?: Mailer,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private readonly logger = new Logger(AdminService.name);

  async createModerator(dto: CreateModeratorDto): Promise<UserDocument> {
    const type =
      dto.role === Role.HOTEL_MODERATOR
        ? ProviderType.HOTEL
        : ProviderType.AIRLINE;
    if (!(await this.providers.exists(type, dto.providerId))) {
      throw new NotFoundException(`The ${type} does not exist`);
    }
    const moderator = await this.users.createModerator({
      name: dto.name,
      email: dto.email,
      role: dto.role,
      temporaryPassword: dto.temporaryPassword,
      assignedProvider: { type, id: new Types.ObjectId(dto.providerId) },
    });
    // GEN-01-B: the invitation is sent after the answer, so a mail failure
    // never undoes the account; the admin can still share the password.
    void this.sendInvitation(moderator, type, dto).catch((error: unknown) =>
      this.logger.error(
        `Invitation to moderator ${moderator.id} failed`,
        error,
      ),
    );
    return moderator;
  }

  private async sendInvitation(
    moderator: UserDocument,
    type: ProviderType,
    dto: CreateModeratorDto,
  ): Promise<void> {
    if (!this.mailer) return;
    const provider = (await this.names.findName(type, dto.providerId)) ?? type;
    const origin = (this.config?.get<string>('CLIENT_ORIGIN') ?? '').replace(
      /\/+$/,
      '',
    );
    await this.mailer.send({
      to: moderator.email,
      subject: `You are invited to manage ${provider}`,
      text: [
        `Hello ${moderator.name},`,
        '',
        `An administrator created a ${type} moderator account for you to manage ${provider}.`,
        '',
        `Log in at ${origin}/login with this email and the temporary password:`,
        dto.temporaryPassword,
        '',
        'You will be asked to choose a new password at your first login.',
      ].join('\n'),
    });
  }

  async listAccounts(query: ListAccountsQueryDto): Promise<AccountsPageDto> {
    const filter: FilterQuery<User> = {};
    if (query.role) filter.role = query.role;
    if (query.status) filter.status = query.status;
    if (query.search) {
      const pattern = { $regex: escapeRegex(query.search), $options: 'i' };
      filter.$or = [{ name: pattern }, { email: pattern }];
    }

    const { rows, total } = await this.users.list(
      filter,
      query.page,
      PAGE_SIZE,
    );
    return {
      data: rows.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        registrationDate: user.createdAt,
      })),
      ...pageMeta(query.page, total),
    };
  }

  async resetPassword(
    actorId: string,
    id: string,
    temporaryPassword: string,
  ): Promise<void> {
    await this.findManagedAccount(id);
    await this.users.setPassword(id, await hashPassword(temporaryPassword), {
      mustChangePassword: true,
    });
    await this.sessions.revokeAllForUser(id);
    await this.audit.record({
      actorId,
      action: 'ACCOUNT_PASSWORD_RESET',
      targetType: 'account',
      targetId: id,
    });
  }

  async suspend(actorId: string, id: string): Promise<void> {
    await this.findManagedAccount(id);
    const updated = await this.users.transitionStatus(
      id,
      AccountStatus.ACTIVE,
      AccountStatus.SUSPENDED,
    );
    if (!updated) throw new ConflictException('Account is not active');

    await this.sessions.revokeAllForUser(id);
    await this.audit.record({
      actorId,
      action: 'ACCOUNT_SUSPENDED',
      targetType: 'account',
      targetId: id,
    });
    await this.notifications.publish({
      type: 'ACCOUNT_SUSPENDED',
      userId: id,
    });
  }

  async reactivate(actorId: string, id: string): Promise<void> {
    await this.findManagedAccount(id);
    const updated = await this.users.transitionStatus(
      id,
      AccountStatus.SUSPENDED,
      AccountStatus.ACTIVE,
    );
    if (!updated) throw new ConflictException('Account is not suspended');

    await this.audit.record({
      actorId,
      action: 'ACCOUNT_REACTIVATED',
      targetType: 'account',
      targetId: id,
    });
    await this.notifications.publish({
      type: 'ACCOUNT_REACTIVATED',
      userId: id,
    });
  }

  async setProviderActive(
    actorId: string,
    type: ProviderType,
    id: string,
    active: boolean,
  ): Promise<void> {
    const result = await this.providers.setActive(type, id, active);
    if (result === 'not_found') {
      throw new NotFoundException(`The ${type} does not exist`);
    }
    if (result === 'unchanged') {
      throw new ConflictException(
        `The ${type} is already ${active ? 'active' : 'deactivated'}`,
      );
    }

    await this.audit.record({
      actorId,
      action: active ? 'PROVIDER_REACTIVATED' : 'PROVIDER_DEACTIVATED',
      targetType: type,
      targetId: id,
    });
    await this.notifications.publish({
      type: active ? 'PROVIDER_REACTIVATED' : 'PROVIDER_DEACTIVATED',
      providerType: type,
      providerId: id,
    });
  }

  async listBookings(query: ListBookingsQueryDto) {
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('from must not be after to');
    }
    const { rows, total } = await this.bookings.list({
      type: query.type,
      status: query.status,
      from: query.from,
      to: query.to && endOfDayIfDateOnly(query.to),
      page: query.page,
      pageSize: PAGE_SIZE,
    });
    return { data: await this.withNames(rows), ...pageMeta(query.page, total) };
  }

  /**
   * ACC-17 shows the user and the provider. The sources store only ids, so the
   * names come from the accounts and the airline or hotel records. A name the
   * source already gave is kept if the record no longer exists.
   */
  private async withNames(rows: AdminBookingRow[]): Promise<AdminBookingRow[]> {
    const userNames = await this.users.findNames(
      rows.map((row) => row.user.id),
    );
    const providerKeys = [
      ...new Set(rows.map((row) => `${row.type}:${row.provider.id}`)),
    ];
    const providerNames = new Map(
      await Promise.all(
        providerKeys.map(async (key) => {
          const [type, id] = key.split(':');
          const providerType =
            type === 'flight' ? ProviderType.AIRLINE : ProviderType.HOTEL;
          return [key, await this.names.findName(providerType, id)] as const;
        }),
      ),
    );
    return rows.map((row) => ({
      ...row,
      user: {
        id: row.user.id,
        name: userNames.get(row.user.id) ?? row.user.name,
      },
      provider: {
        id: row.provider.id,
        name:
          providerNames.get(`${row.type}:${row.provider.id}`) ??
          row.provider.name,
      },
    }));
  }

  /** ACC-07a, ACC-15, ACC-16 cover users and moderators, not other admins. */
  private async findManagedAccount(id: string): Promise<UserDocument> {
    const account = await this.users.findById(id);
    if (!account) throw new NotFoundException('Account not found');
    if (account.role === Role.ADMIN) {
      throw new ForbiddenException('Admin accounts cannot be managed here');
    }
    return account;
  }
}
