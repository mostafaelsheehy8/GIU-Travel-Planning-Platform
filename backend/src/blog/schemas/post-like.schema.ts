import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema';
import { BlogPost } from './blog-post.schema';

@Schema({
  collection: 'likes',
  timestamps: { createdAt: true, updatedAt: false },
})
export class PostLike {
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
  })
  userId!: Types.ObjectId;

  createdAt!: Date;
}

export type PostLikeDocument = HydratedDocument<PostLike>;
export const PostLikeSchema = SchemaFactory.createForClass(PostLike);

/** BLG-06: a user can like a post only once, even with simultaneous requests. */
PostLikeSchema.index({ postId: 1, userId: 1 }, { unique: true });
