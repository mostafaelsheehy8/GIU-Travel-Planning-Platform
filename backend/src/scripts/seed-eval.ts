/**
 * Final-evaluation seed (TA student pack, Seed List). Creates every seeded row
 * through the deployed API, so every business rule, Stripe payment, refund,
 * notification and audit entry is real. The database is touched directly
 * only for what the API cannot do: accounts (made already verified, so no
 * emails go out) and moving bookings into the past (F6/FB6, HB1, RV1).
 *
 *   npm run seed:eval -- --date 2026-12-20   seed everything relative to D
 *   npm run seed:eval -- reapply             right before the slot: U4 lock,
 *                                            S1 idle session, HOLD-F5
 *   npm run seed:eval -- reset --yes-wipe <db name> delete all but reference data and
 *                                            admins, then seed again (needs --date)
 *
 * Env: MONGODB_URI, STRIPE_SECRET_KEY (sk_test_ only), EVAL_API_URL (the
 * backend, e.g. the Railway URL), EVAL_CLIENT_ORIGIN, EVAL_ADMIN_EMAIL,
 * EVAL_ADMIN_PASSWORD, and optional EVAL_PASSWORD for all seeded accounts.
 * London replaces Luxor everywhere (TA's answer, 2026-12-11).
 */
import 'dotenv/config';
import { randomBytes } from 'crypto';
import { mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { deflateSync } from 'zlib';
import { MongoClient, ObjectId, Db } from 'mongodb';
import Stripe from 'stripe';
import { hashPassword } from '../auth/password';

const API = (process.env.EVAL_API_URL ?? '').replace(/\/$/, '');
const CLIENT =
  process.env.EVAL_CLIENT_ORIGIN ?? 'https://giu-travel.vercel.app';
const ADMIN_EMAIL = process.env.EVAL_ADMIN_EMAIL ?? '';
const ADMIN_PASSWORD = process.env.EVAL_ADMIN_PASSWORD ?? '';
const PASSWORD =
  process.env.EVAL_PASSWORD ?? `Eval-${randomBytes(6).toString('hex')}9`;
const DOMAIN = 'giu-eval.test';
const OUT_DIR = join(homedir(), 'giu-eval');
const REFERENCE = [
  'countries',
  'cities',
  'airports',
  'attractions',
  'currencies',
  'exchangerates',
];
const EGP = (pounds: number) => Math.round(pounds * 100); // API amounts are cents

// ---------- small helpers ----------

let D = '';
const day = (n: number) => {
  const d = new Date(`${D}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const idOf = (x: { id?: string; _id?: string }) => String(x.id ?? x._id);
const log = (msg: string) => console.log(`- ${msg}`);

/** A real PNG of one colour, so every upload passes the signature check. */
function png(r: number, g: number, b: number, size = 64): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.alloc(size * 3, Buffer.from([r, g, b])),
  ]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PALETTE: [number, number, number][] = [
  [200, 55, 30],
  [13, 118, 128],
  [242, 180, 40],
  [60, 90, 170],
  [120, 160, 70],
  [150, 60, 140],
];
const images = (n: number) =>
  Array.from({ length: n }, (_, i) => png(...PALETTE[i % PALETTE.length]));

function form(
  field: string,
  files: Buffer[],
  extra: Record<string, string> = {},
): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(extra)) f.append(k, v);
  files.forEach((buf, i) =>
    f.append(
      field,
      new Blob([new Uint8Array(buf)], { type: 'image/png' }),
      `image-${i + 1}.png`,
    ),
  );
  return f;
}

/** One logged-in account talking to the API with its own cookies. */
class Account {
  cookie = '';
  id = '';
  constructor(
    readonly label: string,
    readonly email: string,
    public password: string,
  ) {}

  async login(): Promise<this> {
    const res = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: this.email, password: this.password }),
    });
    if (!res.ok)
      throw new Error(
        `${this.label} login failed: ${res.status} ${await res.text()}`,
      );
    this.cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const me = (await this.call('GET', '/api/auth/me')) as { id: string };
    this.id = idOf(me);
    return this;
  }

  // Raw API JSON: each call site reads only the fields it needs.
  async call(
    method: string,
    path: string,
    body?: unknown,
    retry = true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any> {
    const isForm = body instanceof FormData;
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        cookie: this.cookie,
        ...(body !== undefined && !isForm
          ? { 'content-type': 'application/json' }
          : {}),
      },
      body:
        body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    if (res.status === 401 && retry && this.password) {
      await this.login(); // the access cookie lasts 15 minutes; a long seed outlives it
      return this.call(method, path, body, false);
    }
    const text = await res.text();
    if (!res.ok)
      throw new Error(
        `${this.label}: ${method} ${path} -> ${res.status} ${text.slice(0, 400)}`,
      );
    return text ? JSON.parse(text) : null;
  }
}

// ---------- database-only steps ----------

async function createTraveller(
  db: Db,
  label: string,
  name: string,
  extra: Record<string, unknown> = {},
) {
  const email = `${label.toLowerCase()}@${DOMAIN}`;
  const now = new Date();
  await db.collection('users').insertOne({
    name,
    email,
    passwordHash: await hashPassword(PASSWORD),
    role: 'USER',
    status: 'ACTIVE',
    preferredCurrency: 'EGP',
    consentAcceptedAt: now,
    emailVerifiedAt: now,
    mustChangePassword: false,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });
  return new Account(label, email, PASSWORD).login();
}

/** Moves a paid one-night stay into the past and completes it (HB1, RV1). */
async function pastStay(db: Db, reservationId: string, daysAgo: number) {
  const inDate = new Date();
  inDate.setUTCDate(inDate.getUTCDate() - daysAgo);
  const checkIn = inDate.toISOString().slice(0, 10);
  inDate.setUTCDate(inDate.getUTCDate() + 1);
  const checkOut = inDate.toISOString().slice(0, 10);
  const _id = new ObjectId(reservationId);
  await db
    .collection('hotelreservations')
    .updateOne({ _id }, { $set: { checkIn, checkOut, status: 'Completed' } });
  await db
    .collection('roomnightlocks')
    .updateMany({ ownerId: reservationId }, { $set: { night: checkIn } });
}

/** Moves a flight and its bookings 3 days into the past (F6, FB6); the jobs mark them Departed and Completed. */
async function pastFlight(db: Db, flightId: string) {
  const _id = new ObjectId(flightId);
  const flight = await db.collection('flights').findOne({ _id });
  if (!flight) throw new Error('F6 not found');
  const shift =
    flight.departureTimeUtc.getTime() - (Date.now() - 3 * 86_400_000);
  const dep = new Date(flight.departureTimeUtc.getTime() - shift);
  const arr = new Date(flight.arrivalTimeUtc.getTime() - shift);
  await db.collection('flights').updateOne(
    { _id },
    {
      $set: {
        departureTimeUtc: dep,
        arrivalTimeUtc: arr,
        departureLocalDate: dep.toISOString().slice(0, 10),
      },
    },
  );
  await db.collection('flightbookings').updateMany(
    { 'segments.flightId': _id },
    {
      $set: {
        'segments.$[s].departureTimeUtc': dep,
        'segments.$[s].arrivalTimeUtc': arr,
        'segments.$[s].startDate': dep,
        'segments.$[s].endDate': arr,
      },
    },
    { arrayFilters: [{ 's.flightId': _id }] },
  );
}

// ---------- API flows ----------

let stripe: Stripe;

/** PAY-02 + PAY-01 with a real Stripe test PaymentIntent; waits for the webhook. */
async function pay(user: Account, type: 'flight' | 'hotel', bookingId: string) {
  await user.call(
    'POST',
    `/api/bookings/${type}/${bookingId}/accept-policies`,
    { accepted: true },
  );
  const payment = await user.call('POST', '/api/payments', {
    bookingType: type,
    bookingId,
  });
  const intentId = String(payment.clientSecret).split('_secret_')[0];
  await stripe.paymentIntents.confirm(intentId, {
    payment_method: 'pm_card_visa',
    return_url: CLIENT,
  });
  const path =
    type === 'flight'
      ? `/api/flight-bookings/${bookingId}`
      : `/api/hotel-bookings/${bookingId}`;
  for (let i = 0; i < 30; i++) {
    const booking = await user.call('GET', path);
    if (booking.status === 'Confirmed') return booking;
    await sleep(2000);
  }
  throw new Error(
    `${type} booking ${bookingId} was not confirmed by the Stripe webhook within 60 s`,
  );
}

const passenger = (name: string) => ({
  fullName: name,
  dateOfBirth: '1995-04-12',
  passportOrIdNumber: 'A' + randomBytes(4).toString('hex').toUpperCase(),
});

async function bookFlight(
  user: Account,
  flight: Flight,
  cls = 'Economy',
  count = 1,
) {
  const cabinId = flight.cabins[cls];
  const passengers = Array.from({ length: count }, (_, i) =>
    passenger(`${user.label} Passenger ${i + 1}`),
  );
  const booking = await user.call('POST', '/api/flight-bookings', {
    segments: [{ flightId: flight.id, cabinId }],
    passengers,
  });
  return idOf(booking);
}

async function bookRoom(
  user: Account,
  hotelId: string,
  roomId: string,
  checkIn: string,
  checkOut: string,
) {
  const res = await user.call('POST', '/api/hotel-bookings', {
    hotelId,
    checkIn,
    checkOut,
    rooms: [{ roomId, adults: 1 }],
  });
  return idOf(res);
}

interface Flight {
  id: string;
  number: string;
  cabins: Record<string, string>;
}

async function createFlight(
  mod: Account,
  number: string,
  from: string,
  to: string,
  date: string,
  dep: string,
  arr: string,
  arrDate = date,
  economySeats = 60,
): Promise<Flight> {
  const res = await mod.call('POST', '/api/flights', {
    flightNumber: number,
    departureAirport: from,
    arrivalAirport: to,
    departureLocal: `${date}T${dep}`,
    arrivalLocal: `${arrDate}T${arr}`,
    cabins: [
      {
        class: 'Economy',
        totalSeats: economySeats,
        price: EGP(1000),
        freeBagsPerPassenger: 1,
        maxBagWeightKg: 23,
      },
      {
        class: 'Business',
        totalSeats: 12,
        price: EGP(2000),
        freeBagsPerPassenger: 2,
        maxBagWeightKg: 32,
      },
    ],
  });
  const cabins: Record<string, string> = {};
  for (const c of res.cabins ?? []) cabins[c.class] = idOf(c);
  log(`flight ${number} ${from}->${to} ${date} ${dep}`);
  return { id: idOf(res), number, cabins };
}

async function moderator(
  admin: Account,
  label: string,
  name: string,
  role: string,
  providerId: string,
) {
  const email = `${label.toLowerCase()}@${DOMAIN}`;
  const temporary = `Temp-${randomBytes(5).toString('hex')}7`;
  await admin.call('POST', '/api/admin/moderators', {
    name,
    email,
    role,
    providerId,
    temporaryPassword: temporary,
  });
  const mod = await new Account(label, email, temporary).login();
  await mod.call('PATCH', '/api/auth/change-password', {
    currentPassword: temporary,
    newPassword: PASSWORD,
  });
  mod.password = PASSWORD;
  return mod.login();
}

async function itinerary(
  user: Account,
  title: string,
  countryCodes: string[],
  startDate: string,
  cities: string[],
  publicOne = false,
) {
  const it = await user.call('POST', '/api/itineraries', {
    title,
    countryCodes,
    startDate,
  });
  const id = idOf(it);
  for (const [i, cityId] of cities.entries()) {
    await user.call('POST', `/api/itineraries/${id}/days`, {
      cityId,
      notes: `Day ${i + 1} in ${cityId[0].toUpperCase()}${cityId.slice(1)}`,
    });
  }
  if (publicOne)
    await user.call('PATCH', `/api/itineraries/${id}`, {
      visibility: 'PUBLIC',
    });
  const full = await user.call('GET', `/api/itineraries/${id}`);
  const dayIds: string[] = (full.days ?? []).map(idOf);
  log(
    `itinerary "${title}" (${cities.length} days${publicOne ? ', public' : ''})`,
  );
  return { id, dayIds };
}

// ---------- the Seed List ----------

async function seed(db: Db) {
  const admin = await new Account('A1', ADMIN_EMAIL, ADMIN_PASSWORD).login();
  const accounts: string[] = [
    `A1  admin                 ${ADMIN_EMAIL}  (your existing admin password)`,
  ];
  const note = (label: string, role: string, email: string) =>
    accounts.push(`${label.padEnd(4)}${role.padEnd(22)}${email}`);

  // Accounts (U1-U7 and the review authors), already verified.
  const U1 = await createTraveller(db, 'U1', 'Laila Hassan');
  const U2 = await createTraveller(db, 'U2', 'Omar Fathy');
  const U3 = await createTraveller(db, 'U3', 'Karim Adel');
  const U5 = await createTraveller(db, 'U5', 'Nour Sami');
  const U6 = await createTraveller(db, 'U6', 'Youssef Ali');
  const U7 = await createTraveller(db, 'U7', 'Hana Mostafa');
  await createTraveller(db, 'U4', 'Tarek Nabil'); // locked by `reapply`
  const reviewers: Account[] = [];
  const names = [
    'Mariam Gamal',
    'Ahmed Samir',
    'Salma Reda',
    'Mahmoud Fouad',
    'Yasmin Khaled',
    'Hossam Ezz',
    'Dina Lotfy',
    'Sherif Magdy',
    'Rana Wael',
    'Amr Hesham',
  ];
  for (const [i, n] of names.entries())
    reviewers.push(await createTraveller(db, `R${i + 1}`, n));
  for (const [label, role] of [
    ['U1', 'traveller (main)'],
    ['U2', 'traveller (second)'],
    ['U3', 'traveller (suspended)'],
    ['U4', 'traveller (locked)'],
    ['U5', 'traveller (disposable)'],
    ['U6', 'traveller (for suspension)'],
    ['U7', 'traveller (admin reset)'],
  ])
    note(label, role, `${label.toLowerCase()}@${DOMAIN}`);
  log('accounts U1-U7 and 10 review authors');

  // Airlines and moderators (AL1, AL2, AL4; M1, M2, M5).
  const logo = form('logo', images(1));
  const AL1 = idOf(
    await admin.call('POST', '/api/airlines', { code: 'NL', name: 'Nile Air' }),
  );
  const AL2 = idOf(
    await admin.call('POST', '/api/airlines', {
      code: 'GW',
      name: 'Gulf Wings',
    }),
  );
  const AL4 = idOf(
    await admin.call('POST', '/api/airlines', {
      code: 'DS',
      name: 'Desert Sky',
    }),
  );
  const M1 = await moderator(
    admin,
    'M1',
    'Nile Air Operations',
    'AIRLINE_MODERATOR',
    AL1,
  );
  const M2 = await moderator(
    admin,
    'M2',
    'Gulf Wings Operations',
    'AIRLINE_MODERATOR',
    AL2,
  );
  const M5 = await moderator(
    admin,
    'M5',
    'Desert Sky Operations',
    'AIRLINE_MODERATOR',
    AL4,
  );
  await M1.call('PATCH', `/api/airlines/${AL1}`, logo);
  await M1.call('PUT', `/api/airlines/${AL1}/cancellation-policy`, {
    tiers: [
      { daysBeforeDeparture: 7, refundPercent: 100 },
      { daysBeforeDeparture: 3, refundPercent: 50 },
      { daysBeforeDeparture: 1, refundPercent: 20 },
    ],
  });
  await M1.call('PUT', `/api/airlines/${AL1}/baggage-policy`, {
    extraBagPrice: EGP(200),
    maxExtraBagsPerPassenger: 2,
  });
  note('M1', 'airline moderator AL1', M1.email);
  note('M2', 'airline moderator AL2', M2.email);
  note('M5', 'airline moderator AL4', M5.email);
  log(
    'airlines Nile Air (AL1), Gulf Wings (AL2), Desert Sky (AL4) with moderators',
  );

  // Flights (F1-F11). London (LHR) replaces Luxor.
  const F1 = await createFlight(
    M1,
    'NL101',
    'CAI',
    'LHR',
    day(5),
    '09:00',
    '13:30',
  );
  const F2 = await createFlight(
    M1,
    'NL102',
    'LHR',
    'CAI',
    day(9),
    '15:00',
    '21:30',
  );
  const F3 = await createFlight(
    M1,
    'NL301',
    'DXB',
    'CAI',
    day(7),
    '10:00',
    '12:30',
    day(7),
    1,
  );
  const F4 = await createFlight(
    M1,
    'NL401',
    'CAI',
    'DXB',
    day(5),
    '08:00',
    '12:00',
  );
  const F5 = await createFlight(
    M1,
    'NL501',
    'CAI',
    'DXB',
    day(6),
    '18:00',
    '22:00',
  );
  const F6 = await createFlight(
    M1,
    'NL601',
    'CAI',
    'DXB',
    day(3),
    '07:00',
    '11:00',
  );
  const F7 = await createFlight(
    M1,
    'NL701',
    'DXB',
    'LHR',
    day(6),
    '14:00',
    '18:30',
  );
  const F8 = await createFlight(
    M2,
    'GW801',
    'RUH',
    'CAI',
    day(6),
    '11:00',
    '13:00',
  );
  const F9 = await createFlight(
    M5,
    'DS901',
    'CAI',
    'RUH',
    day(6),
    '12:00',
    '14:30',
  );
  await createFlight(M2, 'GW110', 'DXB', 'CAI', day(5), '06:00', '08:30');
  await createFlight(
    M2,
    'GW111',
    'CAI',
    'DXB',
    day(8),
    '20:00',
    '00:30',
    day(9),
  );
  void F8;

  // Hotels, moderators, rooms (H1, H2, H4; M3, M4; R1-R8).
  const tiers = [
    { daysBefore: 7, refundPercent: 100 },
    { daysBefore: 3, refundPercent: 50 },
    { daysBefore: 1, refundPercent: 20 },
  ];
  const H1 = idOf(
    await admin.call('POST', '/api/hotels', {
      name: 'Nile View Hotel',
      address: '12 Corniche El Nil, Garden City',
      cityId: 'cairo',
      starClass: 5,
      description: 'Rooms over the Nile, ten minutes from Tahrir Square.',
      amenities: ['Wi-Fi', 'Pool', 'Breakfast', 'Airport shuttle'],
    }),
  );
  const H2 = idOf(
    await admin.call('POST', '/api/hotels', {
      name: 'Garden City Inn',
      address: '5 Kasr El Aini Street',
      cityId: 'cairo',
      starClass: 3,
      description: 'A quiet guesthouse near downtown Cairo.',
      amenities: ['Wi-Fi', 'Breakfast'],
    }),
  );
  const H4 = idOf(
    await admin.call('POST', '/api/hotels', {
      name: 'Thames Riverside Inn',
      address: '40 Bankside, Southwark',
      cityId: 'london',
      starClass: 4,
      description: 'Riverside rooms by Tate Modern.',
      amenities: ['Wi-Fi', 'Bar'],
    }),
  );
  const M3 = await moderator(
    admin,
    'M3',
    'Nile View Front Desk',
    'HOTEL_MODERATOR',
    H1,
  );
  const M4 = await moderator(
    admin,
    'M4',
    'Garden City Front Desk',
    'HOTEL_MODERATOR',
    H2,
  );
  const M6 = await moderator(
    admin,
    'M6',
    'Thames Riverside Front Desk',
    'HOTEL_MODERATOR',
    H4,
  );
  note('M3', 'hotel moderator H1', M3.email);
  note('M4', 'hotel moderator H2', M4.email);
  note('M6', 'hotel moderator H4', M6.email);
  await M3.call('POST', `/api/hotels/${H1}/photos`, form('images', images(3)));
  await M3.call('PUT', `/api/hotels/${H1}/policies`, {
    checkInTime: '14:00',
    checkOutTime: '12:00',
    cancellationTiers: tiers,
  });
  await M4.call('PUT', `/api/hotels/${H2}/policies`, {
    checkInTime: '14:00',
    checkOutTime: '12:00',
    cancellationTiers: tiers,
  });
  await M6.call('PUT', `/api/hotels/${H4}/policies`, {
    checkInTime: '15:00',
    checkOutTime: '11:00',
    cancellationTiers: tiers,
  });

  const room = async (
    mod: Account,
    hotel: string,
    name: string,
    price: number,
    from: number,
    to: number,
    occupancy = 2,
  ) => {
    const r = idOf(
      await mod.call('POST', `/api/hotels/${hotel}/rooms`, {
        name,
        type: 'Double',
        beds: 1,
        maxOccupancy: occupancy,
        pricePerNight: EGP(price),
      }),
    );
    await mod.call('POST', `/api/hotels/${hotel}/rooms/${r}/availability`, {
      startDate: day(from),
      endDate: day(to),
    });
    return r;
  };
  const R1 = await room(M3, H1, '101', 1000, 1, 30);
  await room(M3, H1, '102', 1500, 1, 30);
  const R3 = await room(M3, H1, '103', 1200, 1, 30);
  const R4 = await room(M3, H1, '104', 1100, 1, 30);
  const R5 = await room(M3, H1, '105', 1000, 1, 30);
  await room(M3, H1, '106', 2000, 1, 30);
  const R7 = await room(M3, H1, '107', 2000, 1, 30);
  const R8 = await room(M3, H1, '108', 900, 1, 30);
  await M3.call('PATCH', `/api/hotels/${H1}/rooms/${R5}/availability`, {
    action: 'block',
    startDate: day(5),
    endDate: day(8),
  });
  await room(M4, H2, 'G1', 800, 1, 30);
  await room(M4, H2, 'G2', 800, 1, 30);
  await room(M6, H4, 'T1', 1800, 1, 30);
  await room(M6, H4, 'T2', 1800, 1, 30);
  log('hotels H1 (rooms 101-108, 105 blocked D+5..D+8), H2, H4');

  // Flight bookings with real Stripe payments (FB1-FB6).
  const FB1 = await bookFlight(U1, F4);
  await pay(U1, 'flight', FB1);
  const FB2 = await bookFlight(U1, F4);
  await pay(U1, 'flight', FB2);
  await U1.call('POST', `/api/flight-bookings/${FB2}/cancel`, {
    confirm: true,
  }); // earlier refund (STR)
  const FB3 = await bookFlight(U2, F4);
  await pay(U2, 'flight', FB3);
  const FB4 = await bookFlight(U6, F9);
  await pay(U6, 'flight', FB4);
  const FB5 = await bookFlight(U2, F5);
  await pay(U2, 'flight', FB5);
  const FB6 = await bookFlight(U1, F6);
  await pay(U1, 'flight', FB6);
  await pastFlight(db, F6.id);
  log(
    'flight bookings FB1-FB6 paid through Stripe; FB2 cancelled; F6 moved to the past',
  );

  // FB7: a hold whose time has run out; the expiry worker cancels its PaymentIntent.
  const FB7 = await bookFlight(U2, F1);
  await U2.call('POST', `/api/bookings/flight/${FB7}/accept-policies`, {
    accepted: true,
  });
  await U2.call('POST', '/api/payments', {
    bookingType: 'flight',
    bookingId: FB7,
  });
  await db
    .collection('flightbookings')
    .updateOne(
      { _id: new ObjectId(FB7) },
      { $set: { holdExpiresAt: new Date(Date.now() - 60_000) } },
    );

  // NOT1: a schedule change on F4 notifies U1 (FB1).
  await M1.call('PATCH', `/api/flights/${F4.id}`, {
    departureLocal: `${day(5)}T08:30`,
    arrivalLocal: `${day(5)}T12:30`,
  });

  // Hotel reservations (HB1-HB6) and reviews (RV1).
  const HB2 = await bookRoom(U1, H1, R1, day(20), day(22));
  await pay(U1, 'hotel', HB2);
  const HB4 = await bookRoom(U2, H1, R8, day(5), day(6));
  await pay(U2, 'hotel', HB4);
  const HB5 = await bookRoom(U2, H1, R4, day(6), day(7));
  await pay(U2, 'hotel', HB5);
  const HB6 = await bookRoom(U1, H1, R3, day(12), day(13));
  await pay(U1, 'hotel', HB6);
  await U1.call('POST', `/api/hotel-bookings/${HB6}/cancel`, { confirm: true });
  const HB1 = await bookRoom(U1, H1, R7, day(25), day(26));
  await pay(U1, 'hotel', HB1);
  await pastStay(db, HB1, 20);
  const HB3 = await bookRoom(U2, H1, R3, day(14), day(15));
  await db
    .collection('hotelreservations')
    .updateOne(
      { _id: new ObjectId(HB3) },
      { $set: { holdExpiresAt: new Date(Date.now() - 60_000) } },
    );

  const reviewIds: string[] = [];
  const authors = [U5, ...reviewers];
  for (const [i, author] of authors.entries()) {
    const stay = await bookRoom(author, H1, R7, day(10 + i), day(11 + i));
    await pay(author, 'hotel', stay);
    await pastStay(db, stay, 60 - i * 3);
    const review = await author.call(
      'POST',
      `/api/hotel-bookings/${stay}/review`,
      {
        rating: 5 - (i % 3),
        text: `Stay ${i + 1}: clean room and friendly staff by the Nile.`,
      },
    );
    reviewIds.push(idOf(review));
  }
  await M3.call('POST', `/api/reviews/${reviewIds[1]}/reply`, {
    text: 'Thank you, we hope to welcome you again.',
  });
  log(
    'reservations HB1-HB6 (HB1 completed, HB6 cancelled, HB3 expired) and 11 reviews on H1',
  );

  // Itineraries (I1-I7). London replaces Luxor in I1.
  const I1 = await itinerary(
    U1,
    'Cairo and London in 4 days',
    ['EG', 'GB'],
    day(5),
    ['cairo', 'cairo', 'london', 'london'],
  );
  for (const [i, dayId] of I1.dayIds.entries())
    await U1.call(
      'POST',
      `/api/itineraries/${I1.id}/days/${dayId}/activities`,
      {
        name: [
          'Egyptian Museum',
          'Khan el-Khalili',
          'British Museum',
          'Thames walk',
        ][i],
        description: 'Planned visit.',
        time: '10:00',
      },
    );

  const I2 = await itinerary(
    U1,
    'Nile and Dubai in 5 days',
    ['EG', 'AE'],
    day(10),
    ['cairo', 'cairo', 'cairo', 'dubai', 'dubai'],
    true,
  );
  for (const [i, dayId] of I2.dayIds.entries()) {
    const act = await U1.call(
      'POST',
      `/api/itineraries/${I2.id}/days/${dayId}/activities`,
      {
        name: [
          'Pyramids of Giza',
          'Nile felucca ride',
          'Coptic Cairo',
          'Burj Khalifa',
          'Dubai Marina',
        ][i],
        description: 'Highlight of the day.',
        time: '09:30',
        cost: { amount: EGP(300), currency: 'EGP' },
      },
    );
    if (i < 2)
      await U1.call(
        'POST',
        `/api/activities/${idOf(act)}/images`,
        form('images', images(2)),
      );
    await U1.call('POST', `/api/itineraries/${I2.id}/days/${dayId}/budgets`, {
      category: 'food',
      amount: EGP(400),
      currency: 'EGP',
    });
  }
  await U1.call('POST', `/api/itineraries/${I2.id}/transport-costs`, {
    dayId: I2.dayIds[3],
    mode: 'flight',
    fromCityId: 'cairo',
    toCityId: 'dubai',
    amount: EGP(5000),
    currency: 'EGP',
  });

  const I3 = await itinerary(
    U1,
    'Two months in Cairo',
    ['EG'],
    day(40),
    Array(60).fill('cairo'),
    true,
  );
  await U2.call('POST', `/api/itineraries/${I3.id}/clone`);

  const I4 = await itinerary(
    U1,
    'Budget check: Cairo to London',
    ['EG', 'GB'],
    day(15),
    ['cairo', 'london'],
  );
  const [d1, d2] = I4.dayIds;
  await U1.call('POST', `/api/itineraries/${I4.id}/days/${d1}/budgets`, {
    category: 'food',
    amount: EGP(500),
    currency: 'EGP',
  });
  await U1.call('POST', `/api/itineraries/${I4.id}/days/${d1}/budgets`, {
    category: 'accommodation',
    amount: EGP(2000),
    currency: 'EGP',
  });
  await U1.call('POST', `/api/itineraries/${I4.id}/days/${d1}/budgets`, {
    category: 'in_city_transport',
    amount: EGP(300),
    currency: 'EGP',
  });
  await U1.call('POST', `/api/itineraries/${I4.id}/days/${d1}/activities`, {
    name: 'Cairo Tower',
    description: 'Sunset view.',
    cost: { amount: EGP(700), currency: 'EGP' },
  });
  await U1.call('POST', `/api/itineraries/${I4.id}/transport-costs`, {
    dayId: d2,
    mode: 'flight',
    fromCityId: 'cairo',
    toCityId: 'london',
    amount: EGP(1000),
    currency: 'EGP',
  });

  const I5 = await itinerary(U1, 'Mixed currencies', ['EG'], day(20), [
    'cairo',
  ]);
  await U1.call(
    'POST',
    `/api/itineraries/${I5.id}/days/${I5.dayIds[0]}/budgets`,
    { category: 'food', amount: EGP(1000), currency: 'EGP' },
  );
  await U1.call(
    'POST',
    `/api/itineraries/${I5.id}/days/${I5.dayIds[0]}/activities`,
    {
      name: 'Felucca tour',
      description: 'Paid in dollars.',
      cost: { amount: 5000, currency: 'USD' },
    },
  );
  await U1.call('GET', `/api/itineraries/${I5.id}/budget-summary?currency=EGP`); // FX1: caches today's rates

  await itinerary(
    U5,
    'Weekend in Cairo',
    ['EG'],
    day(30),
    ['cairo', 'cairo'],
    true,
  ); // I6
  const I7 = await itinerary(
    U2,
    'Dubai stopover',
    ['AE'],
    day(18),
    ['dubai', 'dubai'],
    true,
  );
  log(
    'itineraries I1-I7 (I3 has 60 days and U2 cloned it; I4 totals 4,500 EGP)',
  );

  // Blog (P1-P15, C1-C3, L1) and reports (REP1-REP4).
  await U1.call('POST', '/api/posts', {
    title: 'Packing list for Egypt',
    body: 'Draft notes for my next trip.',
    tags: ['egypt', 'packing'],
    status: 'DRAFT',
  }).then((p) =>
    U1.call('POST', `/api/posts/${idOf(p)}/images`, form('images', images(1))),
  );
  const P2 = idOf(
    await U1.call('POST', '/api/posts', {
      title: 'Five days along the Nile',
      body: 'From the pyramids to a felucca at sunset, here is how we spent five days in Cairo.',
      tags: ['egypt', 'nile'],
      status: 'PUBLISHED',
      itineraryId: I2.id,
    }),
  );
  await U1.call('POST', `/api/posts/${P2}/images`, form('images', images(2)));
  await U2.call('POST', `/api/posts/${P2}/comments`, {
    content: 'Great tips, thanks for sharing!',
  }); // C1
  await U2.call('POST', `/api/posts/${P2}/like`); // L1
  await U5.call('POST', `/api/posts/${P2}/comments`, {
    content: 'I did the same felucca ride last year.',
  });
  const C2 = idOf(
    await reviewers[0].call('POST', `/api/posts/${P2}/comments`, {
      content: 'This place is overrated, total waste of money!!!',
    }),
  );
  await reviewers[1].call('POST', `/api/posts/${P2}/comments`, {
    content: 'Spam: cheap watches at example dot com',
  }); // C3
  await U2.call('POST', '/api/posts', {
    title: 'A day in Dubai Marina',
    body: 'Walking the marina and the beach.',
    tags: ['dubai'],
    status: 'PUBLISHED',
  }); // P3

  const londonAuthors = [...reviewers, U6]; // P4-P14: 11 posts by different users, distinct scores
  const londonPosts: string[] = [];
  for (const [i, author] of londonAuthors.entries()) {
    londonPosts.push(
      idOf(
        await author.call('POST', '/api/posts', {
          title: `London diary ${i + 1}`,
          body: `Notes from London, day ${i + 1}: museums, markets and the Thames.`,
          tags: ['london'],
          status: 'PUBLISHED',
        }),
      ),
    );
  }
  const likers = [U1, U2, U5, U7, ...reviewers];
  for (const [i, postId] of londonPosts.entries()) {
    const score = i < 10 ? 10 - i : 1; // P4=10 ... P13=1, P14=1
    let given = 0;
    for (const liker of likers) {
      if (given >= score) break;
      if (liker === londonAuthors[i]) continue;
      await liker.call('POST', `/api/posts/${postId}/like`);
      given++;
    }
  }
  await db.collection('posts').updateOne(
    { _id: new ObjectId(londonPosts[9]) },
    {
      $set: {
        publishedAt: new Date(Date.now() - 2 * 86_400_000),
        createdAt: new Date(Date.now() - 2 * 86_400_000),
      },
    },
  ); // P13 older than P14
  await U5.call('POST', '/api/posts', {
    title: 'Weekend in Cairo',
    body: 'Two days, too much koshari.',
    tags: ['egypt'],
    status: 'PUBLISHED',
  }); // P15

  await U1.call('POST', '/api/reports', {
    targetType: 'post',
    targetId: londonPosts[1],
    reason: 'Copied from another website.',
  }); // REP1 on P5
  await U7.call('POST', '/api/reports', {
    targetType: 'comment',
    targetId: C2,
    reason: 'Offensive comment.',
  }); // REP2
  await U2.call('POST', '/api/reports', {
    targetType: 'review',
    targetId: reviewIds[2],
    reason: 'Fake review.',
  }); // REP3
  await U5.call('POST', '/api/reports', {
    targetType: 'itinerary',
    targetId: I7.id,
    reason: 'Misleading prices.',
  }); // REP4
  log('posts P1-P15 with comments, likes and 4 open reports');

  // Admin history (U3 suspended, LOG1) and the evaluator's files.
  await admin.call('PATCH', `/api/admin/accounts/${U3.id}/suspend`);
  await admin.call('PATCH', `/api/admin/accounts/${reviewers[9].id}/suspend`);
  await admin.call(
    'PATCH',
    `/api/admin/accounts/${reviewers[9].id}/reactivate`,
  );
  log(
    'admin actions: U3 suspended, one suspend and reactivate for the audit log',
  );

  writeAccounts(accounts, F7, [F1, F2, F3, F4, F5, F6, F9]);
}

function writeAccounts(accounts: string[], f7: Flight, flights: Flight[]) {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'valid.png'), png(13, 118, 128, 200));
  writeFileSync(join(OUT_DIR, 'logo.png'), png(200, 55, 30, 128));
  images(6).forEach((buf, i) =>
    writeFileSync(join(OUT_DIR, `image-${i + 1}.png`), buf),
  );
  writeFileSync(
    join(OUT_DIR, 'valid.jpg'),
    Buffer.from(
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
      'base64',
    ),
  );
  writeFileSync(
    join(OUT_DIR, 'big.jpg'),
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(6 * 1024 * 1024),
    ]),
  );
  writeFileSync(
    join(OUT_DIR, 'doc.pdf'),
    Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
  );
  const lines = [
    `GIU Travel final evaluation accounts (D = ${D}). Keep private; never commit.`,
    `Password for every seeded account: ${PASSWORD}`,
    '',
    ...accounts,
    'U2 also owns the session S1 (run `reapply` right before the slot).',
    '',
    'Not seeded, for live creation: a new moderator email and temporary password, a new registration email,',
    'and AL3 (e.g. "Cedar Airways", code CDR, logo.png) / H3 (e.g. "Riyadh Palms Hotel", photos image-1..3.png).',
    '',
    `F7 time-zone flight ${f7.number} DXB -> LHR on ${day(6)}: departs 14:00 Asia/Dubai (10:00 UTC), arrives 18:30 Europe/London (18:30 UTC).`,
    `EMPTY search: JFK -> HND on ${day(5)} has no flights.`,
    `Flights: ${flights.map((f) => f.number).join(', ')}. London replaces Luxor (TA, 2026-12-11).`,
    `Test files are in ${OUT_DIR}.`,
  ];
  writeFileSync(join(OUT_DIR, 'eval-accounts.txt'), lines.join('\n') + '\n');
  console.log(
    `\nAccounts and test files written to ${OUT_DIR} (outside the repository).`,
  );
}

// ---------- reapply and reset ----------

async function reapply(db: Db) {
  // U4: five real failed logins lock the account for 15 minutes (ACC-05).
  for (let i = 0; i < 5; i++) {
    await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `u4@${DOMAIN}`,
        password: 'Wrong-password-1',
      }),
    });
  }
  log('U4 locked');
  // S1: U2's sessions look idle for 31 minutes (ACC-06). Log U2 in from the browser first.
  const u2 = await db.collection('users').findOne({ email: `u2@${DOMAIN}` });
  await db.collection('sessions').updateMany(
    { userId: u2?._id, revokedAt: null },
    {
      $set: {
        lastActivityAt: new Date(Date.now() - 31 * 60_000),
        expiresAt: new Date(Date.now() - 60_000),
      },
    },
  );
  log('U2 sessions made idle (S1)');
  // HOLD-F5: a fresh Pending Payment hold on F5 (10 minutes).
  const f5 = await db.collection('flights').findOne({ flightNumber: 'NL501' });
  if (!f5) throw new Error('F5 (NL501) not found: run the seed first');
  const economy = (f5.cabins as { _id: ObjectId; class: string }[]).find(
    (c) => c.class === 'Economy',
  );
  const U1 = await new Account('U1', `u1@${DOMAIN}`, PASSWORD).login();
  await U1.call('POST', '/api/flight-bookings', {
    segments: [{ flightId: String(f5._id), cabinId: String(economy?._id) }],
    passengers: [passenger('U1 Hold')],
  });
  log('HOLD-F5 created (expires in 10 minutes)');
}

/**
 * Stops a wipe when the API (EVAL_API_URL) uses another database than
 * MONGODB_URI: a user written here must be able to log in there.
 */
async function assertSameDatabase(db: Db) {
  const email = `probe-${randomBytes(4).toString('hex')}@${DOMAIN}`;
  const password = `Probe-${randomBytes(6).toString('hex')}1`;
  const { insertedId } = await db.collection('users').insertOne({
    name: 'Seed probe',
    email,
    passwordHash: await hashPassword(password),
    role: 'USER',
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
    mustChangePassword: false,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  try {
    const res = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok)
      throw new Error(
        `The API at ${API} does not use database "${db.databaseName}" (probe login: ${res.status}). Nothing was wiped.`,
      );
  } finally {
    await db.collection('users').deleteOne({ _id: insertedId });
    await db.collection('sessions').deleteMany({ userId: insertedId });
  }
}

async function reset(db: Db) {
  await assertSameDatabase(db);
  console.log(
    `WIPING database "${db.databaseName}": everything except reference data and the real admins.`,
  );
  for (const { name } of await db.listCollections().toArray()) {
    if (REFERENCE.includes(name) || name.startsWith('system.')) continue;
    // Keep the seeding admin and real admins; drop test admins (@example.test, @giu-eval.test).
    const filter =
      name === 'users'
        ? {
            email: { $ne: ADMIN_EMAIL.toLowerCase() },
            $or: [
              { role: { $ne: 'ADMIN' } },
              { email: /@(example|giu-eval)\.test$/i },
            ],
          }
        : {};
    const { deletedCount } = await db.collection(name).deleteMany(filter);
    if (deletedCount) log(`${name}: ${deletedCount} deleted`);
  }
}

// ---------- entry point ----------

async function main() {
  const args = process.argv.slice(2);
  const mode =
    args.find((a) => ['seed', 'reset', 'reapply'].includes(a)) ?? 'seed';
  const dateArg = args[args.indexOf('--date') + 1];
  for (const [name, value] of Object.entries({
    MONGODB_URI: process.env.MONGODB_URI,
    EVAL_API_URL: API,
  })) {
    if (!value) throw new Error(`${name} is required`);
  }
  const key = process.env.STRIPE_SECRET_KEY ?? '';
  if (mode !== 'reapply' && !key.startsWith('sk_test_'))
    throw new Error('STRIPE_SECRET_KEY must be a Stripe test key (sk_test_)');
  stripe = new Stripe(key);
  if (mode !== 'reapply') {
    if (!args.includes('--date') || !/^\d{4}-\d{2}-\d{2}$/.test(dateArg ?? ''))
      throw new Error('Pass the evaluation date: --date YYYY-MM-DD');
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD)
      throw new Error('EVAL_ADMIN_EMAIL and EVAL_ADMIN_PASSWORD are required');
    D = dateArg;
  }
  if (mode === 'reapply' && !process.env.EVAL_PASSWORD)
    throw new Error(
      'EVAL_PASSWORD (from eval-accounts.txt) is required for reapply',
    );

  const client = new MongoClient(process.env.MONGODB_URI as string);
  await client.connect();
  const db = client.db();
  console.log(
    `Database "${db.databaseName}", API ${API}, mode ${mode}${D ? `, D = ${D}` : ''}`,
  );
  try {
    if (mode === 'reset') {
      const named = args[args.indexOf('--yes-wipe') + 1];
      if (!args.includes('--yes-wipe') || named !== db.databaseName)
        throw new Error(
          `reset deletes all non-reference data: confirm with --yes-wipe ${db.databaseName} (the database name)`,
        );
      await reset(db);
      await seed(db);
    } else if (mode === 'reapply') {
      await reapply(db);
    } else {
      await seed(db);
    }
  } finally {
    await client.close();
  }
}

main().catch((error: Error) => {
  console.error(`\nSeed stopped: ${error.message}`);
  process.exitCode = 1;
});
