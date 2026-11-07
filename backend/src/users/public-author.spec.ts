import { toPublicAuthor } from './public-author';
import { AccountStatus } from './user.enums';

describe('toPublicAuthor (ACC-12, ACC-16)', () => {
  const author = { id: 'u1', name: 'Mona' };

  it('shows active users', () => {
    expect(toPublicAuthor({ ...author, status: AccountStatus.ACTIVE })).toEqual(
      { id: 'u1', name: 'Mona' },
    );
  });

  it('keeps the name of suspended users', () => {
    expect(
      toPublicAuthor({ ...author, status: AccountStatus.SUSPENDED }).name,
    ).toBe('Mona');
  });

  it('hides deactivated users', () => {
    expect(
      toPublicAuthor({ ...author, status: AccountStatus.DEACTIVATED }),
    ).toEqual({ id: null, name: 'Deleted user' });
  });

  it('treats a missing user as deleted', () => {
    expect(toPublicAuthor(null).name).toBe('Deleted user');
    expect(toPublicAuthor(undefined).name).toBe('Deleted user');
  });

  it('reads _id from lean results', () => {
    expect(
      toPublicAuthor({
        _id: 'u2',
        name: 'Omar',
        status: AccountStatus.ACTIVE,
      }).id,
    ).toBe('u2');
  });
});
