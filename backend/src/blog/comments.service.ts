import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { assertOwnerOrThrow } from '../auth/ownership';
import {
  PAGE_SIZE,
  PageQueryDto,
  pageOffset,
  toPage,
} from '../common/pagination';
import { ChangeResult } from '../moderation/moderation.ports';
import { PublicAuthor, toPublicAuthor } from '../users/public-author';
import { User, UserDocument } from '../users/schemas/user.schema';
import { Role } from '../users/user.enums';
import { toCommentDto } from './comment.mapper';
import { CreateCommentDto, UpdateCommentDto } from './dto/comment-request.dto';
import { CommentDto, CommentsPageDto } from './dto/comment-response.dto';
import { PostAccessService } from './post-access.service';
import {
  BlogComment,
  BlogCommentDocument,
} from './schemas/blog-comment.schema';
import { BlogPost } from './schemas/blog-post.schema';

const COMMENT_NOT_FOUND = 'Comment not found';

/** GEN-10: hidden comments are shown only to their author and to admins. */
function visibilityFilter(
  viewer: AuthenticatedUser | undefined,
): FilterQuery<BlogComment> {
  if (viewer?.role === Role.ADMIN) return {};
  if (viewer) {
    return {
      $or: [{ hiddenAt: null }, { authorId: new Types.ObjectId(viewer.id) }],
    };
  }
  return { hiddenAt: null };
}

@Injectable()
export class CommentsService {
  constructor(
    @InjectModel(BlogComment.name)
    private readonly comments: Model<BlogComment>,
    @InjectModel(BlogPost.name) private readonly posts: Model<BlogPost>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly access: PostAccessService,
  ) {}

  /** BLG-05: comment on a published post. */
  async create(
    user: AuthenticatedUser,
    postId: string,
    dto: CreateCommentDto,
  ): Promise<CommentDto> {
    const post = await this.access.findPubliclyVisible(postId);
    const comment = await this.comments.create({
      postId: post._id,
      authorId: new Types.ObjectId(user.id),
      content: dto.content,
    });
    await this.posts.updateOne(
      { _id: post._id },
      { $inc: { commentCount: 1 } },
    );
    return toCommentDto(comment, { id: user.id, name: user.name });
  }

  /** BLG-05: the comments of a post the viewer may see, oldest first. */
  async listVisible(
    viewer: AuthenticatedUser | undefined,
    postId: string,
    query: PageQueryDto,
  ): Promise<CommentsPageDto> {
    const { post } = await this.access.findVisibleTo(viewer, postId);
    return this.listForPost(viewer, post._id, query.page);
  }

  /** The same list for a post that has already been checked (used by the post page). */
  async listForPost(
    viewer: AuthenticatedUser | undefined,
    postId: Types.ObjectId,
    page: number,
  ): Promise<CommentsPageDto> {
    const filter: FilterQuery<BlogComment> = {
      postId,
      ...visibilityFilter(viewer),
    };
    const [rows, total] = await Promise.all([
      this.comments
        .find(filter)
        .sort({ createdAt: 1, _id: 1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.comments.countDocuments(filter),
    ]);
    const authors = await this.authorsById(rows.map((row) => row.authorId));
    return toPage(
      rows.map((row) =>
        toCommentDto(row, authors.get(row.authorId.toString()) as PublicAuthor),
      ),
      total,
      page,
    );
  }

  /** BLG-07: edit your own comment. */
  async update(
    user: AuthenticatedUser,
    id: string,
    dto: UpdateCommentDto,
  ): Promise<CommentDto> {
    const comment = await this.findOwnedOrThrow(user, id);
    comment.content = dto.content;
    await comment.save();
    return toCommentDto(comment, { id: user.id, name: user.name });
  }

  /** BLG-07: delete your own comment. */
  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const comment = await this.findOwnedOrThrow(user, id);
    if (!(await this.deleteAndRecount(comment._id))) {
      throw new NotFoundException(COMMENT_NOT_FOUND);
    }
  }

  /** GEN-09: true when anybody can read the comment, so it may be reported. */
  async isReportable(id: string): Promise<boolean> {
    const comment = await this.comments.findById(id);
    if (!comment || comment.hiddenAt) return false;
    try {
      await this.access.findPubliclyVisible(comment.postId.toString());
      return true;
    } catch (error) {
      if (error instanceof NotFoundException) return false;
      throw error;
    }
  }

  /** GEN-10: an admin hides a comment; its author and admins can still see it. */
  async hideAsAdmin(id: string, adminId: string): Promise<ChangeResult> {
    const _id = new Types.ObjectId(id);
    const hidden = await this.comments.findOneAndUpdate(
      { _id, hiddenAt: null },
      { $set: { hiddenAt: new Date(), hiddenBy: new Types.ObjectId(adminId) } },
    );
    if (hidden) {
      // Hidden comments are not counted on the post.
      await this.posts.updateOne(
        { _id: hidden.postId },
        { $inc: { commentCount: -1 } },
      );
      return 'changed';
    }
    return (await this.comments.exists({ _id })) ? 'unchanged' : 'not_found';
  }

  /** GEN-10: an admin deletes a comment. */
  async removeAsAdmin(id: string): Promise<boolean> {
    return this.deleteAndRecount(new Types.ObjectId(id));
  }

  /** Deletes a comment and lowers the post count, unless it was hidden (and so not counted). */
  private async deleteAndRecount(id: Types.ObjectId): Promise<boolean> {
    const removed = await this.comments.findOneAndDelete({ _id: id });
    if (!removed) return false;
    if (!removed.hiddenAt) {
      await this.posts.updateOne(
        { _id: removed.postId },
        { $inc: { commentCount: -1 } },
      );
    }
    return true;
  }

  /** BLG-04: deleting a post deletes its comments. */
  async removeAllForPost(postId: Types.ObjectId): Promise<void> {
    await this.comments.deleteMany({ postId });
  }

  /**
   * 404 when the comment does not exist or is another user's hidden comment;
   * 403 for another user's visible comment.
   */
  private async findOwnedOrThrow(
    user: AuthenticatedUser,
    id: string,
  ): Promise<BlogCommentDocument> {
    const comment = await this.comments.findById(id);
    if (!comment) throw new NotFoundException(COMMENT_NOT_FOUND);
    const isAuthor = comment.authorId.toString() === user.id;
    if (!isAuthor && comment.hiddenAt) {
      throw new NotFoundException(COMMENT_NOT_FOUND);
    }
    assertOwnerOrThrow(user, comment.authorId);
    return comment;
  }

  /** ACC-12: deactivated authors appear as "Deleted user". */
  private async authorsById(
    ids: Types.ObjectId[],
  ): Promise<Map<string, PublicAuthor>> {
    const users = await this.users
      .find({ _id: { $in: ids } })
      .select('name status');
    const byId = new Map(users.map((user) => [user.id as string, user]));
    return new Map(
      ids.map((id) => [id.toString(), toPublicAuthor(byId.get(id.toString()))]),
    );
  }
}
