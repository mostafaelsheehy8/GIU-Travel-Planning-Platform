/** Limits and defaults for the blog module (BLG-01..BLG-12, GEN-05, GEN-08). */

/** GEN-05: every list is paginated with a page size of 10. */
export const PAGE_SIZE = 10;

/** BLG-08: at most 5 tags per post, each at most 30 characters. */
export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 30;

/** BLG-05: a comment is non-empty and at most 500 characters. */
export const MAX_COMMENT_LENGTH = 500;

/** GEN-08 (used by BLG-10): JPG/PNG, at most 5 MB each, at most 5 per post. */
export const MAX_IMAGES_PER_POST = 5;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/*
 * Team defaults. The official workbook does not give these limits, so they are
 * recorded in the decisions log and the handoff note for confirmation.
 */
export const MAX_TITLE_LENGTH = 150;
export const MAX_BODY_LENGTH = 20000;
export const EXCERPT_LENGTH = 150;
export const MAX_REPORT_REASON_LENGTH = 500;
export const MAX_SEARCH_LENGTH = 100;
