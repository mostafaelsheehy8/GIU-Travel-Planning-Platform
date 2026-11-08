import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PageQueryDto, pageOffset, toPage } from './pagination';

describe('Pagination (GEN-05)', () => {
  it('builds the shared page shape with a page size of 10', () => {
    expect(toPage(['a', 'b'], 21, 3)).toEqual({
      data: ['a', 'b'],
      page: 3,
      pageSize: 10,
      total: 21,
      totalPages: 3,
    });
  });

  it('reports zero pages for an empty list', () => {
    expect(toPage([], 0, 1)).toMatchObject({ total: 0, totalPages: 0 });
  });

  it('skips 10 rows per page before the requested one', () => {
    expect(pageOffset(1)).toBe(0);
    expect(pageOffset(4)).toBe(30);
  });

  const query = (value: object) => plainToInstance(PageQueryDto, value);

  it('defaults to page 1 and converts the query string to a number', () => {
    expect(query({}).page).toBe(1);
    expect(query({ page: '2' }).page).toBe(2);
  });

  it.each(['0', '-1', '1.5', 'abc'])('rejects page=%s', (page) => {
    expect(validateSync(query({ page }))).not.toHaveLength(0);
  });
});
