import { NotFoundException } from '@nestjs/common';
import { AuditLog } from '../integration/integration.ports';
import { CommentModerationTarget } from './comment-moderation.target';
import { ContentModerationService } from './content-moderation.service';
import { CONTENT_TYPES, ChangeResult, ContentType } from './moderation.ports';
import { PostModerationTarget } from './post-moderation.target';

function fakeTarget() {
  return {
    isReportable: jest.fn<Promise<boolean>, [string]>(async () => true),
    hide: jest.fn<Promise<ChangeResult>, [string, string]>(
      async () => 'changed',
    ),
    delete: jest.fn<Promise<boolean>, [string]>(async () => true),
  };
}

function setup() {
  const targets = {
    post: fakeTarget(),
    comment: fakeTarget(),
    review: fakeTarget(),
    itinerary: fakeTarget(),
  };
  const audit = {
    record: jest.fn<Promise<void>, [Parameters<AuditLog['record']>[0]]>(
      async () => undefined,
    ),
  };
  const service = new ContentModerationService(
    targets.post as unknown as PostModerationTarget,
    targets.comment as unknown as CommentModerationTarget,
    targets.review,
    targets.itinerary,
    audit,
  );
  return { targets, audit, service };
}

const ALL_TYPES = Object.values(CONTENT_TYPES);

describe('ContentModerationService', () => {
  describe('isReportable', () => {
    it.each(ALL_TYPES)('asks the %s owner', async (type) => {
      const { targets, service } = setup();
      targets[type].isReportable.mockResolvedValueOnce(false);
      expect(await service.isReportable(type, 'id1')).toBe(false);
      expect(targets[type].isReportable).toHaveBeenCalledWith('id1');
    });
  });

  describe('hide', () => {
    it.each(ALL_TYPES)('hides %s and records the audit entry', async (type) => {
      const { targets, audit, service } = setup();
      expect(await service.hide('admin1', type, 'id1')).toBe('changed');
      expect(targets[type].hide).toHaveBeenCalledWith('id1', 'admin1');
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        actorId: 'admin1',
        action: `${type.toUpperCase()}_HIDDEN`,
        targetType: type,
        targetId: 'id1',
      });
    });

    it('does not record anything when the content was already hidden', async () => {
      const { targets, audit, service } = setup();
      targets.post.hide.mockResolvedValueOnce('unchanged');
      expect(await service.hide('admin1', 'post', 'id1')).toBe('unchanged');
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('gives 404 when the content does not exist', async () => {
      const { targets, audit, service } = setup();
      targets.comment.hide.mockResolvedValueOnce('not_found');
      await expect(
        service.hide('admin1', 'comment', 'id1'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it.each(ALL_TYPES)(
      'deletes %s and records the audit entry',
      async (type) => {
        const { targets, audit, service } = setup();
        await service.delete('admin1', type, 'id1');
        expect(targets[type].delete).toHaveBeenCalledWith('id1');
        expect(audit.record).toHaveBeenCalledWith({
          actorId: 'admin1',
          action: `${type.toUpperCase()}_DELETED`,
          targetType: type,
          targetId: 'id1',
        });
      },
    );

    it('gives 404 and records nothing when the content does not exist', async () => {
      const { targets, audit, service } = setup();
      targets.review.delete.mockResolvedValueOnce(false);
      await expect(
        service.delete('admin1', 'review', 'id1'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  it('uses the audit names agreed with Members 1 and 6', async () => {
    const { audit, service } = setup();
    const types: ContentType[] = ['post', 'comment', 'review', 'itinerary'];
    for (const type of types) {
      await service.hide('a', type, 'x');
      await service.delete('a', type, 'x');
    }
    const actions = audit.record.mock.calls.map(([entry]) => entry.action);
    expect(actions).toEqual([
      'POST_HIDDEN',
      'POST_DELETED',
      'COMMENT_HIDDEN',
      'COMMENT_DELETED',
      'REVIEW_HIDDEN',
      'REVIEW_DELETED',
      'ITINERARY_HIDDEN',
      'ITINERARY_DELETED',
    ]);
  });
});
