/** The kinds of content that can be reported, hidden or deleted (GEN-09, GEN-10). */
export const CONTENT_TYPES = {
  POST: 'post',
  COMMENT: 'comment',
  REVIEW: 'review',
  ITINERARY: 'itinerary',
} as const;
export type ContentType = (typeof CONTENT_TYPES)[keyof typeof CONTENT_TYPES];

export type ChangeResult = 'changed' | 'unchanged' | 'not_found';

/** What moderation needs from the module that owns a kind of content. */
export interface ModerationTarget {
  /** True when an ordinary user can open the content, so they may report it. */
  isReportable(id: string): Promise<boolean>;
  /** Hides the content; it stays visible to its author and admins. */
  hide(id: string, actorId: string): Promise<ChangeResult>;
  /** Deletes the content for good. False when it does not exist. */
  delete(id: string): Promise<boolean>;
}

/**
 * The methods Members 5 and 7 expose on their services. `isPublic` is optional:
 * without it, anything that exists can be reported.
 */
export interface ModeratableSource {
  exists(id: string): Promise<boolean>;
  isPublic?(id: string): Promise<boolean>;
  hide(id: string): Promise<ChangeResult>;
  delete(id: string): Promise<boolean>;
}

/** Wraps a member's service so moderation can use it (the actor is not needed). */
export function toModerationTarget(
  source: ModeratableSource,
): ModerationTarget {
  return {
    isReportable: (id) =>
      source.isPublic ? source.isPublic(id) : source.exists(id),
    hide: (id) => source.hide(id),
    delete: (id) => source.delete(id),
  };
}

/** Member 5: reviews (HTL-23). ModerationModule provides it from HotelReviewsService. */
export const REVIEW_MODERATION = Symbol('REVIEW_MODERATION');
/** Member 7: itineraries (ITN-01). ModerationModule provides it from ItinerariesService. */
export const ITINERARY_MODERATION = Symbol('ITINERARY_MODERATION');
