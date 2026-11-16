import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { User, UserDocument } from '../users/schemas/user.schema';
import { canViewPost, isPubliclyVisible } from './post-visibility';
import { BlogPost, BlogPostDocument } from './schemas/blog-post.schema';

const POST_NOT_FOUND = 'Post not found';

export interface PostWithAuthor {
  post: BlogPostDocument;
  author: UserDocument;
}

/** Loads a post for another feature (comments, likes) and applies the visibility rules. */
@Injectable()
export class PostAccessService {
  constructor(
    @InjectModel(BlogPost.name) private readonly posts: Model<BlogPost>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
  ) {}

  /** For reading: 404 unless this viewer may see the post. */
  async findVisibleTo(
    viewer: AuthenticatedUser | undefined,
    id: string,
  ): Promise<PostWithAuthor> {
    const found = await this.load(id);
    if (!canViewPost(found.post, found.author.status, viewer)) {
      throw new NotFoundException(POST_NOT_FOUND);
    }
    return found;
  }

  /** For commenting and liking: 404 unless the post is visible to everybody. */
  async findPubliclyVisible(id: string): Promise<BlogPostDocument> {
    const { post, author } = await this.load(id);
    if (!isPubliclyVisible(post, author.status)) {
      throw new NotFoundException(POST_NOT_FOUND);
    }
    return post;
  }

  private async load(id: string): Promise<PostWithAuthor> {
    const post = await this.posts.findById(id);
    if (!post) throw new NotFoundException(POST_NOT_FOUND);
    const author = await this.users
      .findById(post.authorId)
      .select('name status');
    if (!author) throw new NotFoundException(POST_NOT_FOUND);
    return { post, author };
  }
}
