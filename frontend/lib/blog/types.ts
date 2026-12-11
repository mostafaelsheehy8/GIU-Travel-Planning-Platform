import type { Page } from "@/lib/api/types";
import type { PublicItinerarySummary } from "@/lib/itineraries/types";

/** Shapes of the blog and moderation API (Member 8). */
export interface Author { id: string | null; name: string }
export interface PostImage { id: string; url: string; contentType: string; size: number }
export type PostStatus = "DRAFT" | "PUBLISHED";

export interface PostCard {
  id: string; title: string; excerpt: string; author: Author; publishedAt: string;
  tags: string[]; likeCount: number; commentCount: number;
}
export interface BlogComment {
  id: string; postId: string; author: Author; content: string;
  createdAt: string; updatedAt: string; hidden: boolean;
}
export interface PostDetail {
  id: string; author: Author; title: string; body: string; status: PostStatus;
  tags: string[]; images: PostImage[]; likeCount: number; commentCount: number;
  publishedAt: string | null; createdAt: string; updatedAt: string; hidden: boolean;
  comments: Page<BlogComment>;
  /** BLG-13: the attached public itinerary, or null. Not on post cards. */
  itinerary: PublicItinerarySummary | null;
}
export interface PostSummary {
  id: string; title: string; status: PostStatus; createdAt: string;
  publishedAt: string | null; likeCount: number; commentCount: number; hidden: boolean;
}
export interface LikeState { liked: boolean; likeCount: number }
export interface AuthorItinerary {
  id: string; title: string; countries: { name: string }[]; cities: { name: string }[];
  startDate: string; dayCount: number;
}
export interface AuthorPage {
  author: { id: string; name: string; joinedAt: string };
  posts: Page<PostCard>;
  itineraries: Page<AuthorItinerary>;
}
export type ContentType = "post" | "comment" | "review" | "itinerary";
export type ReportStatus = "OPEN" | "DISMISSED" | "HIDDEN" | "DELETED";
export interface AdminReport {
  id: string; targetType: ContentType; targetId: string; reason: string;
  status: ReportStatus; createdAt: string; reporter: Author;
  resolvedAt: string | null; resolvedBy: string | null;
  /** The page that shows the content (a comment's post, a review's hotel); null once deleted. */
  contentPath: string | null;
}

export const LIMITS = { title: 150, body: 20000, tags: 5, tag: 30, comment: 500, report: 500, images: 5, imageBytes: 5 * 1024 * 1024 } as const;
