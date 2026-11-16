import { Injectable } from '@nestjs/common';
import { CommentsService } from '../blog/comments.service';
import { ChangeResult, ModerationTarget } from './moderation.ports';

/** Moderation of comments, which this module owns (BLG-05, GEN-10). */
@Injectable()
export class CommentModerationTarget implements ModerationTarget {
  constructor(private readonly comments: CommentsService) {}

  isReportable(id: string): Promise<boolean> {
    return this.comments.isReportable(id);
  }

  hide(id: string, actorId: string): Promise<ChangeResult> {
    return this.comments.hideAsAdmin(id, actorId);
  }

  delete(id: string): Promise<boolean> {
    return this.comments.removeAsAdmin(id);
  }
}
