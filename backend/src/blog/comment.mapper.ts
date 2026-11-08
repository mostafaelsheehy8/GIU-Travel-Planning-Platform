import { PublicAuthor } from '../users/public-author';
import { CommentDto } from './dto/comment-response.dto';
import { BlogCommentDocument } from './schemas/blog-comment.schema';

export function toCommentDto(
  comment: BlogCommentDocument,
  author: PublicAuthor,
): CommentDto {
  return {
    id: comment.id,
    postId: comment.postId.toString(),
    author,
    content: comment.content,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    hidden: comment.hiddenAt != null,
  };
}
