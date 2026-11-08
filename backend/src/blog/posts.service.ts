import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { assertOwnerOrThrow } from '../auth/ownership';
import { PublicAuthor, toPublicAuthor } from '../users/public-author';
import { User, UserDocument } from '../users/schemas/user.schema';
import { AccountStatus } from '../users/user.enums';
import { PAGE_SIZE } from './blog.constants';
import { PostStatus } from './blog.enums';
import { CommentsService } from './comments.service';
import { CreatePostDto } from './dto/create-post.dto';
import { PageQueryDto } from './dto/page-query.dto';
import { PostCardsPageDto } from './dto/post-card.dto';
import { PostDetailDto } from './dto/post-detail.dto';
import { PostDto, PostSummariesPageDto } from './dto/post-response.dto';
import { UpdatePostDto } from './dto/update-post.dto';
import { LikesService } from './likes.service';
import { pageOffset, toPage } from './pagination';
import { PostAccessService } from './post-access.service';
import { PostCardRow, toPostCardDto } from './post-card.mapper';
import { toPostDto, toPostSummaryDto } from './post.mapper';
import { escapeRegex } from './regex.util';
import { BlogPost, BlogPostDocument } from './schemas/blog-post.schema';
import { normalizeTagParam } from './tag-param.util';

const POST_NOT_FOUND = 'Post not found';

function selfAuthor(user: AuthenticatedUser): PublicAuthor {
  return { id: user.id, name: user.name };
}

@Injectable()
export class PostsService {
  constructor(
    @InjectModel(BlogPost.name) private readonly posts: Model<BlogPost>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly access: PostAccessService,
    private readonly comments: CommentsService,
    private readonly likes: LikesService,
  ) {}

  /** BLG-01: a new post is a Draft unless the author publishes it. */
  async create(user: AuthenticatedUser, dto: CreatePostDto): Promise<PostDto> {
    const status = dto.status ?? PostStatus.DRAFT;
    const post = await this.posts.create({
      authorId: new Types.ObjectId(user.id),
      title: dto.title,
      body: dto.body,
      tags: dto.tags ?? [],
      status,
      publishedAt: status === PostStatus.PUBLISHED ? new Date() : null,
    });
    return toPostDto(post, selfAuthor(user));
  }

  /**
   * BLG-02, BLG-08, BLG-09: the public list. Only Published posts that are not
   * hidden and whose author is not deactivated. Newest first, or with a keyword
   * (title, tags or author name) ranked by likes + comments, newest on a tie.
   */
  async listPublished(query: {
    page: number;
    tag?: string;
    q?: string;
  }): Promise<PostCardsPageDto> {
    const match: Record<string, unknown> = {
      status: PostStatus.PUBLISHED,
      hiddenAt: null,
    };
    if (query.tag) match.tags = query.tag;

    const keyword = query.q ? escapeRegex(query.q) : undefined;
    const searchStages: PipelineStage[] = keyword
      ? [
          {
            $match: {
              $or: [
                { title: { $regex: keyword, $options: 'i' } },
                { tags: { $regex: keyword, $options: 'i' } },
                { 'author.name': { $regex: keyword, $options: 'i' } },
              ],
            },
          },
          { $addFields: { score: { $add: ['$likeCount', '$commentCount'] } } },
        ]
      : [];

    const pipeline: PipelineStage[] = [
      { $match: match },
      {
        $lookup: {
          from: this.users.collection.name,
          localField: 'authorId',
          foreignField: '_id',
          as: 'author',
        },
      },
      { $unwind: '$author' },
      { $match: { 'author.status': { $ne: AccountStatus.DEACTIVATED } } },
      ...searchStages,
      {
        $sort: keyword
          ? { score: -1, publishedAt: -1, _id: -1 }
          : { publishedAt: -1, _id: -1 },
      },
      {
        $facet: {
          rows: [
            { $skip: pageOffset(query.page) },
            { $limit: PAGE_SIZE },
            {
              $project: {
                title: 1,
                body: 1,
                tags: 1,
                likeCount: 1,
                commentCount: 1,
                publishedAt: 1,
                'author._id': 1,
                'author.name': 1,
              },
            },
          ],
          total: [{ $count: 'n' }],
        },
      },
    ];

    const [result] = await this.posts.aggregate<{
      rows: PostCardRow[];
      total: { n: number }[];
    }>(pipeline);
    return toPage(
      result.rows.map(toPostCardDto),
      query.page,
      result.total[0]?.n ?? 0,
    );
  }

  /** BLG-08: the same list for one tag given in the URL. */
  async listByTag(
    rawTag: string,
    query: PageQueryDto,
  ): Promise<PostCardsPageDto> {
    const tag = normalizeTagParam(rawTag);
    if (!tag) return toPage([], query.page, 0);
    return this.listPublished({ page: query.page, tag });
  }

  /** BLG-02: one post with its first page of comments, if the viewer may see it. */
  async findVisible(
    viewer: AuthenticatedUser | undefined,
    id: string,
  ): Promise<PostDetailDto> {
    const { post, author } = await this.access.findVisibleTo(viewer, id);
    const comments = await this.comments.listForPost(viewer, post._id, 1);
    return { ...toPostDto(post, toPublicAuthor(author)), comments };
  }

  /** BLG-03: the author's own posts, drafts included, newest first. */
  async listMine(
    user: AuthenticatedUser,
    query: PageQueryDto,
  ): Promise<PostSummariesPageDto> {
    const filter = { authorId: new Types.ObjectId(user.id) };
    const [rows, total] = await Promise.all([
      this.posts
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pageOffset(query.page))
        .limit(PAGE_SIZE),
      this.posts.countDocuments(filter),
    ]);
    return toPage(rows.map(toPostSummaryDto), query.page, total);
  }

  /** BLG-04, BLG-08: edit the author's own post, including its tags and status. */
  async update(
    user: AuthenticatedUser,
    id: string,
    dto: UpdatePostDto,
  ): Promise<PostDto> {
    const post = await this.findOwnedOrThrow(user, id);
    if (dto.title !== undefined) post.title = dto.title;
    if (dto.body !== undefined) post.body = dto.body;
    if (dto.tags !== undefined) post.tags = dto.tags;
    if (dto.status !== undefined && dto.status !== post.status) {
      post.status = dto.status;
      post.publishedAt =
        dto.status === PostStatus.PUBLISHED ? new Date() : null;
    }
    await post.save();
    return toPostDto(post, selfAuthor(user));
  }

  /** BLG-04: delete the author's own post together with its comments and likes. */
  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const post = await this.findOwnedOrThrow(user, id);
    await post.deleteOne();
    await Promise.all([
      this.comments.removeAllForPost(post._id),
      this.likes.removeAllForPost(post._id),
    ]);
  }

  /**
   * 404 when the post does not exist, or when it is another user's draft or
   * hidden post (they may not know it exists); 403 for another user's
   * published post.
   */
  private async findOwnedOrThrow(
    user: AuthenticatedUser,
    id: string,
  ): Promise<BlogPostDocument> {
    const post = await this.posts.findById(id);
    if (!post) throw new NotFoundException(POST_NOT_FOUND);
    const isAuthor = post.authorId.toString() === user.id;
    if (!isAuthor && (post.status === PostStatus.DRAFT || post.hiddenAt)) {
      throw new NotFoundException(POST_NOT_FOUND);
    }
    assertOwnerOrThrow(user, post.authorId);
    return post;
  }
}
