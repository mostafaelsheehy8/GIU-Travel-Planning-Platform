import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/decorators';
import { ContentModerationService } from './content-moderation.service';
import { AdminReportDto } from './dto/report-response.dto';
import { ReportAction, ReportStatus } from './moderation.enums';
import { ContentType } from './moderation.ports';
import { ReportsService } from './reports.service';

/** The admin actions of GEN-10: act on a report, or hide and delete content directly. */
@Injectable()
export class AdminModerationService {
  constructor(
    private readonly moderation: ContentModerationService,
    private readonly reports: ReportsService,
  ) {}

  /** Resolve an open report by dismissing it, hiding the content or deleting it. */
  async resolveReport(
    admin: AuthenticatedUser,
    reportId: string,
    action: ReportAction,
  ): Promise<AdminReportDto> {
    const report = await this.reports.findOpenOrThrow(reportId);
    const targetId = report.targetId.toString();
    try {
      if (action === ReportAction.DISMISS) {
        await this.reports.dismiss(admin.id, report._id);
      } else if (action === ReportAction.HIDE) {
        await this.hideContent(admin.id, report.targetType, targetId);
      } else {
        await this.deleteContent(admin.id, report.targetType, targetId);
      }
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new NotFoundException(
          'The reported content no longer exists; dismiss the report instead',
        );
      }
      throw error;
    }
    return this.reports.getAdminReport(reportId);
  }

  /** Hides content and resolves every open report about it. */
  async hideContent(
    adminId: string,
    type: ContentType,
    id: string,
  ): Promise<'changed' | 'unchanged'> {
    const result = await this.moderation.hide(adminId, type, id);
    await this.reports.closeOpenForTarget(
      type,
      id,
      ReportStatus.HIDDEN,
      adminId,
    );
    return result;
  }

  /** Deletes content and resolves every open report about it. */
  async deleteContent(
    adminId: string,
    type: ContentType,
    id: string,
  ): Promise<void> {
    await this.moderation.delete(adminId, type, id);
    await this.reports.closeOpenForTarget(
      type,
      id,
      ReportStatus.DELETED,
      adminId,
    );
  }
}
