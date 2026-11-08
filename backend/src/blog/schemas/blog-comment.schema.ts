import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema';
import { MAX_COMMENT_LENGTH } from '../blog.constants';
import { BlogPost } from './blog-post.schema';

@Schema({ collection: 'comments', timestamps: true })
export class BlogComment {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: BlogPost.name,
    required: true,
  })
  postId!: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: User.name,
    required: true,
    index: true,
  })
  authorId!: Types.ObjectId;

  /** BLG-05: not empty, at most 500 characters. */
  @Prop({ required: true, trim: true, maxlength: MAX_COMMENT_LENGTH })
  content!: string;

  /** GEN-10: set when an admin hides the comment; it stays visible to its author and admins. */
  @Prop({ type: Date, default: null })
  hiddenAt!: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: User.name, default: null })
  hiddenBy!: Types.ObjectId | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export type BlogCommentDocument = HydratedDocument<BlogComment>;
export const BlogCommentSchema = SchemaFactory.createForClass(BlogComment);

/** Comments of a post are listed oldest first (BLG-05). */
BlogCommentSchema.index({ postId: 1, createdAt: 1, _id: 1 });
