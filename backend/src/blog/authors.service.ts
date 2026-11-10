import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { PAGE_SIZE, pageOffset, toPage } from '../common/pagination';
import { User, UserDocument } from '../users/schemas/user.schema';
import { AccountStatus, Role } from '../users/user.enums';
import { PostStatus } from './blog.enums';
import { PUBLIC_ITINERARIES, PublicItineraries } from './blog.ports';
import { AuthorPageQueryDto } from './dto/author-page-query.dto';
import { AuthorPageDto } from './dto/author-page.dto';
import { PostCardsPageDto } from './dto/post-card.dto';
import { toPostCardDto } from './post-card.mapper';
import { BlogPost } from './schemas/blog-post.schema';

@Injectable()
export class AuthorsService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(BlogPost.name) private readonly posts: Model<BlogPost>,
    @Inject(PUBLIC_ITINERARIES)
    private readonly itineraries: PublicItineraries,
  ) {}

  /**
   * BLG-12: name, join date, published posts and public itineraries. Unknown
   * ids, deactivated users (ACC-12) and accounts that cannot write posts
   * (admins and moderators) give 404, so the page shows nothing about them.
   */
  async getAuthorPage(
    id: string,
    query: AuthorPageQueryDto,
  ): Promise<AuthorPageDto> {
    const user = await this.users
      .findById(id)
      .select('name role status createdAt');
    if (
      !user ||
      user.role !== Role.USER ||
      user.status === AccountStatus.DEACTIVATED
    ) {
      throw new NotFoundException('Author not found');
    }
    const [posts, itineraries] = await Promise.all([
      this.publishedPosts(user, query.postsPage),
      this.itineraries.findPublicByOwner(user.id, query.itinerariesPage),
    ]);
    return {
      author: { id: user.id, name: user.name, joinedAt: user.createdAt },
      posts,
      itineraries,
    };
  }

  /** Published posts that are not hidden, newest first; suspended authors stay visible (ACC-16). */
  private async publishedPosts(
    author: UserDocument,
    page: number,
  ): Promise<PostCardsPageDto> {
    const filter = {
      authorId: author._id,
      status: PostStatus.PUBLISHED,
      hiddenAt: null,
    };
    const [rows, total] = await Promise.all([
      this.posts
        .find(filter)
        .sort({ publishedAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(PAGE_SIZE),
      this.posts.countDocuments(filter),
    ]);
    const cards = rows.map((row) =>
      toPostCardDto({
        _id: row._id,
        title: row.title,
        body: row.body,
        tags: row.tags,
        likeCount: row.likeCount,
        commentCount: row.commentCount,
        publishedAt: row.publishedAt ?? row.createdAt,
        author: { _id: author._id, name: author.name },
      }),
    );
    return toPage(cards, total, page);
  }
}
