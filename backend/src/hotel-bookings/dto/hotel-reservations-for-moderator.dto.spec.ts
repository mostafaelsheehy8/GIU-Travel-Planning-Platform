import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BOOKING_STATUSES } from '../../integration/integration.ports';
import { ModeratorReservationsQueryDto } from './hotel-reservations-for-moderator.dto';

// The same checks the global ValidationPipe runs on Member 4's route.
const errorsFor = async (query: Record<string, unknown>) =>
  (
    await validate(plainToInstance(ModeratorReservationsQueryDto, query), {
      whitelist: true,
      forbidNonWhitelisted: true,
    })
  ).map((error) => error.property);

describe('ModeratorReservationsQueryDto (HTL-22)', () => {
  it('needs nothing: every status, page 1', async () => {
    const query = plainToInstance(ModeratorReservationsQueryDto, {});

    expect(await validate(query)).toEqual([]);
    expect(query.page).toBe(1);
    expect(query.status).toBeUndefined();
  });

  it.each([...BOOKING_STATUSES])('accepts the status %s', async (status) => {
    expect(await errorsFor({ status })).toEqual([]);
  });

  it.each(['confirmed', 'Soon', ''])(
    'rejects the status %p',
    async (status) => {
      expect(await errorsFor({ status })).toEqual(['status']);
    },
  );

  it.each(['0', '-1', '1.5', 'two'])('rejects the page %p', async (page) => {
    expect(await errorsFor({ page })).toEqual(['page']);
  });

  it('reads the page from the query string', async () => {
    expect(
      plainToInstance(ModeratorReservationsQueryDto, { page: '3' }).page,
    ).toBe(3);
  });

  it('rejects an unknown filter', async () => {
    expect(await errorsFor({ guestEmail: 'x@y.z' })).toEqual(['guestEmail']);
  });
});
