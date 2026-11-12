import { Logger } from '@nestjs/common';
import { UploadsService } from '../uploads/uploads.service';

/**
 * ITN-12 (team decision): deletes image files that no activity refers to any
 * more. The database is the source of truth, so this runs after the images
 * were removed from it, and a file that cannot be deleted is logged instead
 * of failing the request: the worst outcome is an unused file on disk, never
 * an activity pointing at a missing image.
 *
 * Each file is tried on its own, so one failure does not leave the rest.
 */
export async function deleteImageFiles(
  uploads: UploadsService,
  logger: Logger,
  urls: string[],
  reason: string,
): Promise<void> {
  for (const url of urls) {
    try {
      await uploads.remove(url);
    } catch (error) {
      logger.error(
        `${reason}, but its image file ${url} could not be deleted: ${String(error)}`,
      );
    }
  }
}
