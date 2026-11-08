import { pageOffset, toPage } from './pagination';

describe('pagination', () => {
  it('builds the agreed list shape', () => {
    const page = toPage(['a', 'b'], 3, 22);
    expect(page).toEqual({
      data: ['a', 'b'],
      page: 3,
      pageSize: 10,
      total: 22,
      totalPages: 3,
    });
  });

  it('rounds the page count up', () => {
    expect(toPage([], 1, 21).totalPages).toBe(3);
  });

  it('does not add an extra page for an exact multiple of 10', () => {
    expect(toPage([], 1, 20).totalPages).toBe(2);
  });

  it('reports no pages for an empty list', () => {
    expect(toPage([], 1, 0)).toEqual({
      data: [],
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
  });

  it('skips the right number of rows', () => {
    expect(pageOffset(1)).toBe(0);
    expect(pageOffset(2)).toBe(10);
    expect(pageOffset(5)).toBe(40);
  });
});
