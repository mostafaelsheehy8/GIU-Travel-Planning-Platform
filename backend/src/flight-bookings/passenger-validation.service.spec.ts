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

  // GEN-02: each error names the passenger and field it is about.
  it.each([
    [
      'passengers.1.baggageBags',
      { baggageBags: 4, baggageWeightKg: 40 },
      'Passenger baggage count exceeds the limit',
    ],
    [
      'passengers.1.baggageWeightKg',
      { baggageBags: 1, baggageWeightKg: 30 },
      'Passenger baggage weight exceeds the limit',
    ],
    [
      'passengers.1.dateOfBirth',
      { dateOfBirth: new Date(now.getTime() + 86_400_000) },
      'Passenger date of birth is invalid',
    ],
    [
      'passengers.1.fullName',
      { fullName: '  ' },
      'Passenger full name is required',
    ],
    [
      'passengers.1.passportOrIdNumber',
      { passportOrIdNumber: '' },
      'Passenger passport or ID is required',
    ],
  ])('reports %s as a field error', (field, change, message) => {
    const second = {
      fullName: 'Second',
      dateOfBirth: dob(40),
      passportOrIdNumber: 'S1',
      ...change,
    };
    try {
      service.validateAndPrice(
        [
          { fullName: 'Adult', dateOfBirth: dob(30), passportOrIdNumber: 'A1' },
          second,
        ],
        10000,
        policy,
        now,
      );
      throw new Error('expected a validation error');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toEqual({
        statusCode: 400,
        message,
        error: 'Bad Request',
        details: [{ field, messages: [message] }],
      });
    }
  });

  it('reports booking-wide passenger rules on the passengers field', () => {
    try {
      service.validateAndPrice(
        [{ fullName: 'Child', dateOfBirth: dob(5), passportOrIdNumber: 'C1' }],
        10000,
        policy,
        now,
      );
      throw new Error('expected a validation error');
    } catch (error) {
      expect((error as BadRequestException).getResponse()).toMatchObject({
        message: 'At least one adult is required',
        details: [
          { field: 'passengers', messages: ['At least one adult is required'] },
        ],
      });
    }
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
