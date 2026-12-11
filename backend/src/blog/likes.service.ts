import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { LikeStateDto } from './dto/like-state.dto';
import { isDuplicateKeyError } from './mongo-errors';
import { PostAccessService } from './post-access.service';
import { BlogPost } from './schemas/blog-post.schema';
import { PostLike } from './schemas/post-like.schema';

@Injectable()
export class LikesService {
  constructor(
    @InjectModel(PostLike.name) private readonly likes: Model<PostLike>,
    @InjectModel(BlogPost.name) private readonly posts: Model<BlogPost>,
    private readonly access: PostAccessService,
  ) {}

  /** BLG-06: like a published post once. */
  async like(user: AuthenticatedUser, postId: string): Promise<LikeStateDto> {
    const post = await this.access.findPubliclyVisible(postId);
    try {
      await this.likes.create({
        postId: post._id,
        userId: new Types.ObjectId(user.id),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('You already like this post');
      }
      throw error;
    }
    return this.changeCount(post._id, 1, true);
  }

  /**
   * BLG-06: whether this user likes the post, so the page can start in the
   * right state. Only for posts anyone may like (404 otherwise, as for POST).
   */
  async state(user: AuthenticatedUser, postId: string): Promise<LikeStateDto> {
    const post = await this.access.findPubliclyVisible(postId);
    const liked = await this.likes.exists({
      postId: post._id,
      userId: new Types.ObjectId(user.id),
    });
    return { liked: liked !== null, likeCount: post.likeCount };
  }

  /** BLG-06: remove your like. */
  async unlike(user: AuthenticatedUser, postId: string): Promise<LikeStateDto> {
    const removed = await this.likes.findOneAndDelete({
      postId: new Types.ObjectId(postId),
      userId: new Types.ObjectId(user.id),
    });
    if (!removed) throw new NotFoundException('You have not liked this post');
    return this.changeCount(removed.postId, -1, false);
  }

  /** BLG-04: deleting a post deletes its likes. */
  async removeAllForPost(postId: Types.ObjectId): Promise<void> {
    await this.likes.deleteMany({ postId });
  }

  private async changeCount(
    postId: Types.ObjectId,
    delta: 1 | -1,
    liked: boolean,
  ): Promise<LikeStateDto> {
    const post = await this.posts.findByIdAndUpdate(
      postId,
      { $inc: { likeCount: delta } },
      { new: true },
    );
    return { liked, likeCount: post?.likeCount ?? 0 };
  }
}
