import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { isDuplicateKeyError } from '../blog/mongo-errors';
import { pageOffset, PAGE_SIZE, toPage } from '../common/pagination';
import { PublicAuthor, toPublicAuthor } from '../users/public-author';
import { User, UserDocument } from '../users/schemas/user.schema';
import {
  CONTENT_NOT_FOUND,
  ContentModerationService,
} from './content-moderation.service';
import { CreateReportDto } from './dto/create-report.dto';
import { ListReportsQueryDto } from './dto/list-reports-query.dto';
import {
  AdminReportDto,
  AdminReportsPageDto,
  ReportDto,
} from './dto/report-response.dto';
import { ReportStatus } from './moderation.enums';
import { ContentType } from './moderation.ports';
import { toAdminReportDto, toReportDto } from './report.mapper';
import { Report, ReportDocument } from './schemas/report.schema';

const REPORT_NOT_FOUND = 'Report not found';

@Injectable()
export class ReportsService {
  constructor(
    @InjectModel(Report.name) private readonly reports: Model<Report>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly moderation: ContentModerationService,
  ) {}

  /** GEN-09: report content that the user can see, with a reason, once per item. */
  async create(
    user: AuthenticatedUser,
    dto: CreateReportDto,
  ): Promise<ReportDto> {
    if (!(await this.moderation.isReportable(dto.targetType, dto.targetId))) {
      throw new NotFoundException(CONTENT_NOT_FOUND);
    }
    try {
      const report = await this.reports.create({
        reporterId: new Types.ObjectId(user.id),
        targetType: dto.targetType,
        targetId: new Types.ObjectId(dto.targetId),
        reason: dto.reason,
      });
      return toReportDto(report);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('You already reported this item');
      }
      throw error;
    }
  }

  /** GEN-10: the reports an admin can act on; open ones by default, oldest first. */
  async list(query: ListReportsQueryDto): Promise<AdminReportsPageDto> {
    const filter: FilterQuery<Report> = {
      status: query.status ?? ReportStatus.OPEN,
    };
    if (query.type) filter.targetType = query.type;
    const [rows, total] = await Promise.all([
      this.reports
        .find(filter)
        .sort({ createdAt: 1, _id: 1 })
        .skip(pageOffset(query.page))
        .limit(PAGE_SIZE),
      this.reports.countDocuments(filter),
    ]);
    const reporters = await this.reportersById(
      rows.map((row) => row.reporterId),
    );
    return toPage(
      rows.map((row) =>
        toAdminReportDto(
          row,
          reporters.get(row.reporterId.toString()) as PublicAuthor,
        ),
      ),
      total,
      query.page,
    );
  }

  /** One report in the admin shape. */
  async getAdminReport(id: string): Promise<AdminReportDto> {
    const report = await this.reports.findById(id);
    if (!report) throw new NotFoundException(REPORT_NOT_FOUND);
    const reporters = await this.reportersById([report.reporterId]);
    return toAdminReportDto(
      report,
      reporters.get(report.reporterId.toString()) as PublicAuthor,
    );
  }

  /** 404 if there is no such report, 409 if it was already resolved. */
  async findOpenOrThrow(id: string): Promise<ReportDocument> {
    const report = await this.reports.findById(id);
    if (!report) throw new NotFoundException(REPORT_NOT_FOUND);
    if (report.status !== ReportStatus.OPEN) {
      throw new ConflictException('This report was already resolved');
    }
    return report;
  }

  /** GEN-10: dismiss a report and keep the content as it is. */
  async dismiss(adminId: string, reportId: Types.ObjectId): Promise<void> {
    const dismissed = await this.reports.findOneAndUpdate(
      { _id: reportId, status: ReportStatus.OPEN },
      {
        $set: {
          status: ReportStatus.DISMISSED,
          resolvedBy: new Types.ObjectId(adminId),
          resolvedAt: new Date(),
        },
      },
    );
    if (!dismissed) {
      throw new ConflictException('This report was already resolved');
    }
  }

  /** Once the content is hidden or deleted, every open report about it is resolved. */
  async closeOpenForTarget(
    type: ContentType,
    targetId: string,
    status: ReportStatus.HIDDEN | ReportStatus.DELETED,
    adminId: string,
  ): Promise<void> {
    await this.reports.updateMany(
      {
        targetType: type,
        targetId: new Types.ObjectId(targetId),
        status: ReportStatus.OPEN,
      },
      {
        $set: {
          status,
          resolvedBy: new Types.ObjectId(adminId),
          resolvedAt: new Date(),
        },
      },
    );
  }

  /** ACC-12: deactivated reporters appear as "Deleted user". */
  private async reportersById(
    ids: Types.ObjectId[],
  ): Promise<Map<string, PublicAuthor>> {
    const users = await this.users
      .find({ _id: { $in: ids } })
      .select('name status');
    const byId = new Map(users.map((user) => [user.id as string, user]));
    return new Map(
      ids.map((id) => [id.toString(), toPublicAuthor(byId.get(id.toString()))]),
    );
  }
}
