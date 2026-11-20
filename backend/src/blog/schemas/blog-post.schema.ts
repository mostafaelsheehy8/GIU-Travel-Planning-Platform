import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema';
import { PostStatus } from '../blog.enums';

/** BLG-10: an image attached to a post (at most 5, see GEN-08). */
@Schema()
export class PostImage {
  _id!: Types.ObjectId;

  @Prop({ required: true })
  url!: string;

  @Prop({ required: true })
  contentType!: string;

  @Prop({ required: true })
  size!: number;
}

export const PostImageSchema = SchemaFactory.createForClass(PostImage);

@Schema({ collection: 'posts', timestamps: true })
export class BlogPost {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: User.name,
    required: true,
    index: true,
  })
  authorId!: Types.ObjectId;

  @Prop({ required: true, trim: true })
  title!: string;

  @Prop({ required: true })
  body!: string;

  @Prop({
    type: String,
    enum: Object.values(PostStatus),
    default: PostStatus.DRAFT,
  })
  status!: PostStatus;

  /** BLG-08: at most 5 tags, stored trimmed and lower-cased. */
  @Prop({ type: [String], default: [] })
  tags!: string[];

  @Prop({ type: [PostImageSchema], default: [] })
  images!: PostImage[];

  /**
   * BLG-13 (bonus): one of the author's own public itineraries, or null. Kept
   * when the itinerary stops being public; it is shown again if it becomes
   * public again (see PostsService.toDto).
   */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  itineraryId!: Types.ObjectId | null;

  /** Kept in step with the likes collection (BLG-06). */
  @Prop({ default: 0, min: 0 })
  likeCount!: number;

  /** Kept in step with the comments collection (BLG-05). */
  @Prop({ default: 0, min: 0 })
  commentCount!: number;

  /** Set while the post is Published and null for drafts. */
  @Prop({ type: Date, default: null })
  publishedAt!: Date | null;

  /** GEN-10: set when an admin hides the post; it stays visible to its author and admins. */
  @Prop({ type: Date, default: null })
  hiddenAt!: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: User.name, default: null })
  hiddenBy!: Types.ObjectId | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export type BlogPostDocument = HydratedDocument<BlogPost>;
export const BlogPostSchema = SchemaFactory.createForClass(BlogPost);

BlogPostSchema.index({ status: 1, publishedAt: -1 });
BlogPostSchema.index({ tags: 1 });
BlogPostSchema.index({ authorId: 1, createdAt: -1 });
