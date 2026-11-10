import { Injectable } from '@nestjs/common';
import { PostsService } from '../blog/posts.service';
import { ChangeResult, ModerationTarget } from './moderation.ports';

/** Moderation of posts, which this module owns (BLG-01, GEN-10). */
@Injectable()
export class PostModerationTarget implements ModerationTarget {
  constructor(private readonly posts: PostsService) {}

  isReportable(id: string): Promise<boolean> {
    return this.posts.isReportable(id);
  }

  hide(id: string, actorId: string): Promise<ChangeResult> {
    return this.posts.hideAsAdmin(id, actorId);
  }

  delete(id: string): Promise<boolean> {
    return this.posts.removeAsAdmin(id);
  }
}
