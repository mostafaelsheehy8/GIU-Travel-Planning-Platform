import { PublicAuthor } from '../users/public-author';
import { AdminReportDto, ReportDto } from './dto/report-response.dto';
import { ReportDocument } from './schemas/report.schema';

export function toReportDto(report: ReportDocument): ReportDto {
  return {
    id: report.id,
    targetType: report.targetType,
    targetId: report.targetId.toString(),
    reason: report.reason,
    status: report.status,
    createdAt: report.createdAt,
  };
}

export function toAdminReportDto(
  report: ReportDocument,
  reporter: PublicAuthor,
  contentPath: string | null = null,
): AdminReportDto {
  return {
    ...toReportDto(report),
    reporter,
    resolvedAt: report.resolvedAt,
    resolvedBy: report.resolvedBy ? report.resolvedBy.toString() : null,
    contentPath,
  };
}
