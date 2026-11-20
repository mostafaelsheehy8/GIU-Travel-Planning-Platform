import { BadRequestException } from '@nestjs/common';
import { PassengerValidationService } from './passenger-validation.service';

const now = new Date('2026-11-08T12:00:00.000Z');
const policy = {
  freeBags: 1,
  maxWeightKg: 23,
  extraBagPrice: 2500,
  maxExtraBags: 2,
};

function dob(yearsAgo: number): Date {
  return new Date(
    Date.UTC(
      now.getUTCFullYear() - yearsAgo,
      now.getUTCMonth(),
      now.getUTCDate(),
    ),
  );
}

describe('PassengerValidationService', () => {
  const service = new PassengerValidationService();

  it('prices adults and children at the cabin fare and infants at 10%', () => {
    const result = service.validateAndPrice(
      [
        {
          fullName: 'Adult',
          dateOfBirth: dob(30),
          passportOrIdNumber: 'A1',
          baggageBags: 2,
          baggageWeightKg: 30,
        },
        {
          fullName: 'Child',
          dateOfBirth: dob(5),
          passportOrIdNumber: 'C1',
        },
        {
          fullName: 'Infant',
          dateOfBirth: dob(1),
          passportOrIdNumber: 'I1',
        },
      ],
      10000,
      policy,
      now,
    );

    expect(result.seatsNeeded).toBe(2);
    expect(result.totalAmount).toBe(10000 + 2500 + 10000 + 1000);
    expect(result.passengers.map(({ type }) => type)).toEqual([
      'adult',
      'child',
      'infant',
    ]);
  });

  it.each([
    ['no passengers', []],
    [
      'no adult',
      [
        {
          fullName: 'Child',
          dateOfBirth: dob(5),
          passportOrIdNumber: 'C1',
        },
      ],
    ],
    [
      'too many infants',
      [
        {
          fullName: 'Adult',
          dateOfBirth: dob(30),
          passportOrIdNumber: 'A1',
        },
        {
          fullName: 'Infant 1',
          dateOfBirth: dob(1),
          passportOrIdNumber: 'I1',
        },
        {
          fullName: 'Infant 2',
          dateOfBirth: dob(1),
          passportOrIdNumber: 'I2',
        },
      ],
    ],
  ])('rejects %s', (_label, passengers) => {
    expect(() =>
      service.validateAndPrice(passengers, 10000, policy, now),
    ).toThrow(BadRequestException);
  });

  it('rejects baggage beyond the airline policy', () => {
    expect(() =>
      service.validateAndPrice(
        [
          {
            fullName: 'Adult',
            dateOfBirth: dob(30),
            passportOrIdNumber: 'A1',
            baggageBags: 4,
            baggageWeightKg: 92,
          },
        ],
        10000,
        policy,
        now,
      ),
    ).toThrow('Passenger baggage count exceeds the limit');
  });

  // FLT-12(b): adult 12+, child 2-11, infant under 2, on the birthday itself.
  it.each([
    ['the day before the 2nd birthday', 2, 1, 'infant'],
    ['the 2nd birthday', 2, 0, 'child'],
    ['the day before the 12th birthday', 12, 1, 'child'],
    ['the 12th birthday', 12, 0, 'adult'],
  ])('types a passenger on %s', (_label, years, daysShort, expected) => {
    const birthday = dob(years);
    const dateOfBirth = new Date(birthday.getTime() + daysShort * 86_400_000);
    const result = service.validateAndPrice(
      [
        { fullName: 'Adult', dateOfBirth: dob(30), passportOrIdNumber: 'A1' },
        { fullName: 'Young', dateOfBirth, passportOrIdNumber: 'Y1' },
      ],
      10000,
      policy,
      now,
    );
    expect(result.passengers[1].type).toBe(expected);
  });
});
