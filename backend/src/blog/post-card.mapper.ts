import { Types } from 'mongoose';
import { PostCardDto } from './dto/post-card.dto';
import { makeExcerpt } from './excerpt.util';

/** A published post joined with its author, as returned by the list query. */
export interface PostCardRow {
  _id: Types.ObjectId;
  title: string;
  body: string;
  tags: string[];
  likeCount: number;
  commentCount: number;
  publishedAt: Date;
  author: { _id: Types.ObjectId; name: string };
}

export function toPostCardDto(row: PostCardRow): PostCardDto {
  return {
    id: row._id.toString(),
    title: row.title,
    excerpt: makeExcerpt(row.body),
    author: { id: row.author._id.toString(), name: row.author.name },
    publishedAt: row.publishedAt,
    tags: [...row.tags],
    likeCount: row.likeCount,
    commentCount: row.commentCount,
  };
}
