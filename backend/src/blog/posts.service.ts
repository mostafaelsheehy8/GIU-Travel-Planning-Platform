import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/decorators';
import { assertOwnerOrThrow } from '../auth/ownership';
import {
  PAGE_SIZE,
  PageQueryDto,
  pageOffset,
  toPage,
} from '../common/pagination';
import { ChangeResult } from '../moderation/moderation.ports';
import { IMAGE_RULES, UploadedImageFile } from '../uploads/uploads.constants';
import { UploadsService } from '../uploads/uploads.service';
import { PublicAuthor, toPublicAuthor } from '../users/public-author';
import { User, UserDocument } from '../users/schemas/user.schema';
import { AccountStatus } from '../users/user.enums';
import { PostStatus } from './blog.enums';
import {
  PUBLIC_ITINERARIES,
  PublicItineraries,
  PublicItinerarySummary,
} from './blog.ports';
import { CommentsService } from './comments.service';
import { CreatePostDto } from './dto/create-post.dto';
import { PostCardsPageDto } from './dto/post-card.dto';
import { PostDetailDto } from './dto/post-detail.dto';
import { PostDto, PostSummariesPageDto } from './dto/post-response.dto';
import { UpdatePostDto } from './dto/update-post.dto';
import { LikesService } from './likes.service';
import { PostAccessService } from './post-access.service';
import { isPubliclyVisible } from './post-visibility';
import { PostCardRow, toPostCardDto } from './post-card.mapper';
import { toPostDto, toPostSummaryDto } from './post.mapper';
import { escapeRegex } from './regex.util';
import { BlogPost, BlogPostDocument } from './schemas/blog-post.schema';
import { normalizeTagParam } from './tag-param.util';

const POST_NOT_FOUND = 'Post not found';
const IMAGE_NOT_FOUND = 'Image not found';

function selfAuthor(user: AuthenticatedUser): PublicAuthor {
  return { id: user.id, name: user.name };
}

/**
 * BLG-13: the same 400 for a missing, private, hidden or someone else's
 * itinerary, so a private itinerary's existence is never revealed.
 */
function invalidItinerary(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Validation failed',
    error: 'Bad Request',
    details: [
      {
        field: 'itineraryId',
        messages: ['itineraryId must be one of your own public itineraries'],
      },
    ],
  });
}

@Injectable()
export class PostsService {
  private readonly logger = new Logger(PostsService.name);

  constructor(
    @InjectModel(BlogPost.name) private readonly posts: Model<BlogPost>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    private readonly access: PostAccessService,
    private readonly comments: CommentsService,
    private readonly likes: LikesService,
    private readonly uploads: UploadsService,
    @Inject(PUBLIC_ITINERARIES)
    private readonly itineraries: PublicItineraries,
  ) {}

  /** BLG-01: a new post is a Draft unless the author publishes it. */
  async create(user: AuthenticatedUser, dto: CreatePostDto): Promise<PostDto> {
    const status = dto.status ?? PostStatus.DRAFT;
    const itineraryId = dto.itineraryId
      ? await this.checkItinerary(user, dto.itineraryId)
      : null;
    const post = await this.posts.create({
      authorId: new Types.ObjectId(user.id),
      title: dto.title,
      body: dto.body,
      tags: dto.tags ?? [],
      status,
      publishedAt: status === PostStatus.PUBLISHED ? new Date() : null,
      itineraryId,
    });
    return this.toDto(post, selfAuthor(user));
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
      result.total[0]?.n ?? 0,
      query.page,
    );
  }

  /** BLG-08: the same list for one tag given in the URL. */
  async listByTag(
    rawTag: string,
    query: PageQueryDto,
  ): Promise<PostCardsPageDto> {
    const tag = normalizeTagParam(rawTag);
    if (!tag) return toPage([], 0, query.page);
    return this.listPublished({ page: query.page, tag });
  }

  /** BLG-02: one post with its first page of comments, if the viewer may see it. */
  async findVisible(
    viewer: AuthenticatedUser | undefined,
    id: string,
  ): Promise<PostDetailDto> {
    const { post, author } = await this.access.findVisibleTo(viewer, id);
    const comments = await this.comments.listForPost(viewer, post._id, 1);
    return { ...(await this.toDto(post, toPublicAuthor(author))), comments };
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
    return toPage(rows.map(toPostSummaryDto), total, query.page);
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
    if (dto.itineraryId === null) {
      post.itineraryId = null;
    } else if (
      dto.itineraryId !== undefined &&
      dto.itineraryId !== post.itineraryId?.toString()
    ) {
      // Re-sending the attached id keeps it without checking it again.
      post.itineraryId = await this.checkItinerary(user, dto.itineraryId);
    }
    if (dto.status !== undefined && dto.status !== post.status) {
      post.status = dto.status;
      post.publishedAt =
        dto.status === PostStatus.PUBLISHED ? new Date() : null;
    }
    await post.save();
    return this.toDto(post, selfAuthor(user));
  }

  /** BLG-04: delete the author's own post together with its comments and likes. */
  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const post = await this.findOwnedOrThrow(user, id);
    await this.deleteWithChildren(post);
  }

  /**
   * BLG-10, GEN-08: attach images to the author's own post. UploadsService
   * checks the files (JPG or PNG, 5 MB, at most 5 per post) and writes them;
   * the conditional update below keeps two simultaneous uploads from going
   * past the limit.
   */
  async addImages(
    user: AuthenticatedUser,
    id: string,
    files: UploadedImageFile[] | undefined,
  ): Promise<PostDto> {
    const post = await this.findOwnedOrThrow(user, id);
    const saved = await this.uploads.saveImages(files, {
      kind: 'post',
      existingCount: post.images.length,
    });
    const max = IMAGE_RULES.post.max;
    const updated = await this.posts.findOneAndUpdate(
      // No image at index (max - saved.length) means room for all new ones.
      { _id: post._id, [`images.${max - saved.length}`]: { $exists: false } },
      {
        $push: {
          images: {
            $each: saved.map((image) => ({
              url: image.url,
              contentType: image.contentType,
              size: image.size,
            })),
          },
        },
      },
      { new: true },
    );
    if (!updated) {
      await this.removeFiles(saved.map((image) => image.url));
      if (!(await this.posts.exists({ _id: post._id }))) {
        throw new NotFoundException(POST_NOT_FOUND);
      }
      throw new BadRequestException(`A post can have at most ${max} images`);
    }
    return this.toDto(updated, selfAuthor(user));
  }

  /** BLG-10: remove one image from the author's own post, and its file. */
  async removeImage(
    user: AuthenticatedUser,
    id: string,
    imageId: string,
  ): Promise<void> {
    const post = await this.findOwnedOrThrow(user, id);
    const image = post.images.find((item) => item._id.toString() === imageId);
    if (!image) throw new NotFoundException(IMAGE_NOT_FOUND);
    const updated = await this.posts.findOneAndUpdate(
      { _id: post._id, 'images._id': image._id },
      { $pull: { images: { _id: image._id } } },
    );
    if (!updated) throw new NotFoundException(IMAGE_NOT_FOUND);
    await this.removeFiles([image.url]);
  }

  /** GEN-09: true when anybody can open the post, so it may be reported. */
  async isReportable(id: string): Promise<boolean> {
    const post = await this.posts.findById(id);
    if (!post) return false;
    const author = await this.users.findById(post.authorId).select('status');
    return author != null && isPubliclyVisible(post, author.status);
  }

  /** GEN-10: an admin hides a post; its author and admins can still see it. */
  async hideAsAdmin(id: string, adminId: string): Promise<ChangeResult> {
    const _id = new Types.ObjectId(id);
    const hidden = await this.posts.findOneAndUpdate(
      { _id, hiddenAt: null },
      { $set: { hiddenAt: new Date(), hiddenBy: new Types.ObjectId(adminId) } },
    );
    if (hidden) return 'changed';
    return (await this.posts.exists({ _id })) ? 'unchanged' : 'not_found';
  }

  /** GEN-10: an admin deletes a post together with its comments and likes. */
  async removeAsAdmin(id: string): Promise<boolean> {
    const post = await this.posts.findById(id);
    if (!post) return false;
    await this.deleteWithChildren(post);
    return true;
  }

  private async deleteWithChildren(post: BlogPostDocument): Promise<void> {
    await post.deleteOne();
    await Promise.all([
      this.comments.removeAllForPost(post._id),
      this.likes.removeAllForPost(post._id),
      this.removeFiles(post.images.map((image) => image.url)),
    ]);
  }

  /** Deletes image files; a file that cannot be deleted never fails the request. */
  private async removeFiles(urls: string[]): Promise<void> {
    if (urls.length === 0) return;
    try {
      await this.uploads.remove(urls);
    } catch (error) {
      this.logger.warn(
        `Could not delete image files: ${(error as Error).message}`,
      );
    }
  }

  /**
   * 404 when the post does not exist, or when it is another user's draft or
   * hidden post (they may not know it exists); 403 for another user's
   * published post.
   */
  /**
   * BLG-13: one of the user's own public itineraries (Member 7's assertOwned
   * and isPublic), else the same 400 whatever the reason.
   */
  private async checkItinerary(
    user: AuthenticatedUser,
    id: string,
  ): Promise<Types.ObjectId> {
    try {
      await this.itineraries.assertOwned(user, id);
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof ForbiddenException
      ) {
        throw invalidItinerary();
      }
      throw error;
    }
    if (!(await this.itineraries.isPublic(id))) throw invalidItinerary();
    return new Types.ObjectId(id);
  }

  /**
   * BLG-13: the attached itinerary's public summary, or null when none is
   * attached or it is no longer public. Read each time, so it follows the
   * itinerary's current visibility.
   */
  private async attachedItinerary(
    post: BlogPostDocument,
  ): Promise<PublicItinerarySummary | null> {
    if (!post.itineraryId) return null;
    const [summary] = await this.itineraries.findPublicSummaries([
      post.itineraryId.toString(),
    ]);
    return summary ?? null;
  }

  private async toDto(
    post: BlogPostDocument,
    author: PublicAuthor,
  ): Promise<PostDto> {
    return toPostDto(post, author, await this.attachedItinerary(post));
  }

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
