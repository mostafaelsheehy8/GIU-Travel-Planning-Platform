import { ApiProperty } from '@nestjs/swagger';
import { IMAGE_TYPES } from '../uploads/uploads.constants';

/** An amount in one currency, in the currency's smallest unit. */
export class MoneyView {
  @ApiProperty({ example: 1500, description: 'Integer minor units' })
  amount!: number;

  @ApiProperty({ example: 'USD' })
  currency!: string;
}

/** ITN-12, GEN-08: an image attached to an activity. */
export class ActivityImageView {
  @ApiProperty({ description: 'Used to remove the image' })
  id!: string;

  @ApiProperty({
    example: '/uploads/activities/3f2b8c1e-5a47-4c0d-9b1e-2f6a7d8e9c10.jpg',
    description: 'Relative to the server origin, outside the /api prefix',
  })
  url!: string;

  @ApiProperty({ enum: Object.keys(IMAGE_TYPES), example: 'image/jpeg' })
  contentType!: string;

  @ApiProperty({ example: 204800, description: 'Size in bytes' })
  size!: number;
}

/** ITN-10: an activity of one itinerary day. */
export class ActivityView {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  itineraryId!: string;

  @ApiProperty()
  dayId!: string;

  @ApiProperty({ example: 'Giza Pyramids' })
  name!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '09:30',
    description: '24-hour HH:mm, or null when no time is set',
  })
  time!: string | null;

  @ApiProperty({
    type: MoneyView,
    nullable: true,
    description: 'Null when no cost is set',
  })
  cost!: MoneyView | null;

  @ApiProperty({
    type: [ActivityImageView],
    description: 'ITN-12: up to 5 images, in the order added',
  })
  images!: ActivityImageView[];
}

/** The stored fields the views read, from a lean query or toObject(). */
export interface StoredActivity {
  _id: unknown;
  itineraryId: unknown;
  dayId: unknown;
  name: string;
  description: string;
  time?: string | null;
  cost?: { amount: number; currency: string } | null;
  /** Missing on activities stored before images existed. */
  images?: ActivityImageView[];
}

export function toActivityView(activity: StoredActivity): ActivityView {
  return {
    id: String(activity._id),
    itineraryId: String(activity.itineraryId),
    dayId: String(activity.dayId),
    name: activity.name,
    description: activity.description,
    time: activity.time ?? null,
    cost: activity.cost
      ? { amount: activity.cost.amount, currency: activity.cost.currency }
      : null,
    images: (activity.images ?? []).map((image) => ({
      id: image.id,
      url: image.url,
      contentType: image.contentType,
      size: image.size,
    })),
  };
}

/**
 * A day's schedule order: timed activities first, earliest first, then the
 * ones with no time. Ties keep the order they were added in (ids of new
 * documents increase over time). "HH:mm" strings compare correctly as text.
 */
export function compareActivities(a: ActivityView, b: ActivityView): number {
  if (a.time !== b.time) {
    if (a.time === null) return 1;
    if (b.time === null) return -1;
    return a.time < b.time ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Each day's activities in schedule order, keyed by day id. */
export function activitiesByDay(
  activities: StoredActivity[],
): Map<string, ActivityView[]> {
  const byDay = new Map<string, ActivityView[]>();
  for (const activity of activities) {
    const view = toActivityView(activity);
    const list = byDay.get(view.dayId);
    if (list) list.push(view);
    else byDay.set(view.dayId, [view]);
  }
  for (const list of byDay.values()) list.sort(compareActivities);
  return byDay;
}
