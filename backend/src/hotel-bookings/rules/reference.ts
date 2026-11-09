import { randomInt } from 'crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const LENGTH = 6;

/**
 * HTL-17, agreed with Member 3: `HTL-` plus 6 random capital letters or
 * digits (flights use `FLT-`, so the two never collide). Uniqueness is
 * enforced by the unique index on `reference`; a rare clash is retried.
 * `random(n)` returns a whole number from 0 to n - 1; tests can replace it.
 */
export function newReservationReference(
  random: (max: number) => number = randomInt,
): string {
  let code = '';
  for (let i = 0; i < LENGTH; i += 1) code += ALPHABET[random(ALPHABET.length)];
  return `HTL-${code}`;
}
