import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ItinerariesModule } from '../itineraries/itineraries.module';
import { ItinerariesService } from '../itineraries/itineraries.service';
import { UsersModule } from '../users/users.module';
import { AuthorsController } from './authors.controller';
import { AuthorsService } from './authors.service';
import { PUBLIC_ITINERARIES } from './blog.ports';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';
import { LikesController } from './likes.controller';
import { LikesService } from './likes.service';
import { PostAccessService } from './post-access.service';
import { PostsController } from './posts.controller';
import { PostsService } from './posts.service';
import { BlogComment, BlogCommentSchema } from './schemas/blog-comment.schema';
import { BlogPost, BlogPostSchema } from './schemas/blog-post.schema';
import { PostLike, PostLikeSchema } from './schemas/post-like.schema';
import { TagsController } from './tags.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BlogPost.name, schema: BlogPostSchema },
      { name: BlogComment.name, schema: BlogCommentSchema },
      { name: PostLike.name, schema: PostLikeSchema },
    ]),
    UsersModule,
    ItinerariesModule,
  ],
  controllers: [
    PostsController,
    TagsController,
    CommentsController,
    LikesController,
    AuthorsController,
  ],
  providers: [
    PostsService,
    PostAccessService,
    CommentsService,
    LikesService,
    AuthorsService,
    { provide: PUBLIC_ITINERARIES, useExisting: ItinerariesService },
  ],
  exports: [PostsService, CommentsService],
})
export class BlogModule {}
