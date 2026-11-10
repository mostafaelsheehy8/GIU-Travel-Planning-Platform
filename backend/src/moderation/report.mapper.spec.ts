import { ReportStatus } from './moderation.enums';
import { toAdminReportDto, toReportDto } from './report.mapper';
import { ReportDocument } from './schemas/report.schema';

function stubReport(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    targetType: 'post',
    targetId: { toString: () => 'p1' },
    reason: 'Spam',
    status: ReportStatus.OPEN,
    createdAt: new Date('2026-04-01T00:00:00Z'),
    resolvedAt: null,
    resolvedBy: null,
    ...overrides,
  } as unknown as ReportDocument;
}

describe('toReportDto', () => {
  it('maps what the reporter needs', () => {
    expect(toReportDto(stubReport())).toEqual({
      id: 'r1',
      targetType: 'post',
      targetId: 'p1',
      reason: 'Spam',
      status: ReportStatus.OPEN,
      createdAt: new Date('2026-04-01T00:00:00Z'),
    });
  });
});

describe('toAdminReportDto', () => {
  const reporter = { id: 'u1', name: 'Ali' };

  it('adds the reporter and leaves the resolution empty for an open report', () => {
    const dto = toAdminReportDto(stubReport(), reporter);
    expect(dto).toMatchObject({
      id: 'r1',
      reporter,
      resolvedAt: null,
      resolvedBy: null,
    });
  });

  it('shows who resolved a report and when', () => {
    const resolved = stubReport({
      status: ReportStatus.HIDDEN,
      resolvedAt: new Date('2026-04-02T00:00:00Z'),
      resolvedBy: { toString: () => 'admin1' },
    });
    expect(toAdminReportDto(resolved, reporter)).toMatchObject({
      status: ReportStatus.HIDDEN,
      resolvedAt: new Date('2026-04-02T00:00:00Z'),
      resolvedBy: 'admin1',
    });
  });

  it('keeps the "Deleted user" reporter as given', () => {
    const dto = toAdminReportDto(stubReport(), {
      id: null,
      name: 'Deleted user',
    });
    expect(dto.reporter).toEqual({ id: null, name: 'Deleted user' });
  });
});
