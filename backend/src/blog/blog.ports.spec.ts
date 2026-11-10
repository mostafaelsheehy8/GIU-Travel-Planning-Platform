import { Logger } from '@nestjs/common';
import { itinerariesNotConnected } from './blog.ports';

describe('itinerariesNotConnected', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('gives an empty page in the shared list shape', async () => {
    const page = await itinerariesNotConnected.findPublicByOwner('user1', 3);
    expect(page).toEqual({
      data: [],
      page: 3,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
  });

  it('keeps working when called again', async () => {
    await itinerariesNotConnected.findPublicByOwner('user1', 1);
    const again = await itinerariesNotConnected.findPublicByOwner('user2', 1);
    expect(again.total).toBe(0);
  });
});
