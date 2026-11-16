import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ResolveReportDto } from './resolve-report.dto';

async function fields(plain: Record<string, unknown>) {
  const errors = await validate(plainToInstance(ResolveReportDto, plain));
  return errors.map((error) => error.property);
}

describe('ResolveReportDto', () => {
  it.each(['dismiss', 'hide', 'delete'])('accepts %s', async (action) => {
    expect(await fields({ action })).toEqual([]);
  });

  it.each(['HIDE', 'ban', '', 5])('rejects %p', async (action) => {
    expect(await fields({ action })).toEqual(['action']);
  });

  it('rejects a missing action', async () => {
    expect(await fields({})).toEqual(['action']);
  });
});
