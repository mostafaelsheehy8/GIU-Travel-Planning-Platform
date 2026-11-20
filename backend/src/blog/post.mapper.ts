import { PublicAuthor } from '../users/public-author';
import { PublicItinerarySummary } from './blog.ports';
import { PostDto, PostImageDto, PostSummaryDto } from './dto/post-response.dto';
import { BlogPostDocument, PostImage } from './schemas/blog-post.schema';

function toPostImageDto(image: PostImage): PostImageDto {
  return {
    id: image._id.toString(),
    url: image.url,
    contentType: image.contentType,
    size: image.size,
  };
}

export function toPostDto(
  post: BlogPostDocument,
  author: PublicAuthor,
  itinerary: PublicItinerarySummary | null = null,
): PostDto {
  return {
    id: post.id,
    author,
    title: post.title,
    body: post.body,
    status: post.status,
    tags: [...post.tags],
    images: post.images.map(toPostImageDto),
    likeCount: post.likeCount,
    commentCount: post.commentCount,
    publishedAt: post.publishedAt,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    hidden: post.hiddenAt != null,
    itinerary,
  };
}

export function toPostSummaryDto(post: BlogPostDocument): PostSummaryDto {
  return {
    id: post.id,
    title: post.title,
    status: post.status,
    createdAt: post.createdAt,
    publishedAt: post.publishedAt,
    likeCount: post.likeCount,
    commentCount: post.commentCount,
    hidden: post.hiddenAt != null,
  };
}
