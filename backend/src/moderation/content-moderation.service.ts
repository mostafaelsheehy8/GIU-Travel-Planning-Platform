import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AUDIT_LOG, AuditLog } from '../integration/integration.ports';
import { CommentModerationTarget } from './comment-moderation.target';
import {
  CONTENT_TYPES,
  ContentType,
  ITINERARY_MODERATION,
  ModerationTarget,
  REVIEW_MODERATION,
} from './moderation.ports';
import { PostModerationTarget } from './post-moderation.target';

export const CONTENT_NOT_FOUND = 'Content not found';

/**
 * Hides and deletes any kind of reported content (GEN-10) and writes the audit
 * entry for each change (GEN-07). Reviews and itineraries belong to Members 5
 * and 7, so their own services do the work and write nothing to the audit log.
 */
@Injectable()
export class ContentModerationService {
  private readonly targets: Record<ContentType, ModerationTarget>;

  constructor(
    posts: PostModerationTarget,
    comments: CommentModerationTarget,
    @Inject(REVIEW_MODERATION) reviews: ModerationTarget,
    @Inject(ITINERARY_MODERATION) itineraries: ModerationTarget,
    @Inject(AUDIT_LOG) private readonly audit: AuditLog,
  ) {
    this.targets = {
      [CONTENT_TYPES.POST]: posts,
      [CONTENT_TYPES.COMMENT]: comments,
      [CONTENT_TYPES.REVIEW]: reviews,
      [CONTENT_TYPES.ITINERARY]: itineraries,
    };
  }

  /** GEN-09: can an ordinary user open this content, so that they may report it? */
  isReportable(type: ContentType, id: string): Promise<boolean> {
    return this.targets[type].isReportable(id);
  }

  /** Hides the content. 404 if it does not exist; 'unchanged' if it was already hidden. */
  async hide(
    adminId: string,
    type: ContentType,
    id: string,
  ): Promise<'changed' | 'unchanged'> {
    const result = await this.targets[type].hide(id, adminId);
    if (result === 'not_found') throw new NotFoundException(CONTENT_NOT_FOUND);
    if (result === 'changed') {
      await this.audit.record({
        actorId: adminId,
        action: `${type.toUpperCase()}_HIDDEN`,
        targetType: type,
        targetId: id,
      });
    }
    return result;
  }

  /** Deletes the content for good. 404 if it does not exist. */
  async delete(adminId: string, type: ContentType, id: string): Promise<void> {
    const removed = await this.targets[type].delete(id);
    if (!removed) throw new NotFoundException(CONTENT_NOT_FOUND);
    await this.audit.record({
      actorId: adminId,
      action: `${type.toUpperCase()}_DELETED`,
      targetType: type,
      targetId: id,
    });
  }
}
