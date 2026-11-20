import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { createTestContext, TestContext } from './helpers';

type Parameter = {
  name: string;
  in: string;
  required?: boolean;
  schema?: { minimum?: number; default?: number };
};
type Operation = {
  parameters?: Parameter[];
  responses?: Record<string, unknown>;
};

/**
 * GEN-05: the backend is evaluated through Swagger UI, so every paged list
 * must show an optional `?page` there. The Swagger CLI plugin only reads
 * *.dto.ts files, so the shared PageQueryDto (common/pagination.ts) declares
 * it explicitly; this test fails if a paged list loses it.
 */
describe('Swagger ?page on every paged list (GEN-05)', () => {
  let ctx: TestContext;
  let doc: OpenAPIObject;

  // BLG-12 pages its two lists separately (postsPage, itinerariesPage).
  const OWN_PAGE_PARAMS = new Set(['/api/authors/{id}']);

  beforeAll(async () => {
    ctx = await createTestContext();
    doc = SwaggerModule.createDocument(ctx.app, new DocumentBuilder().build());
  });
  afterAll(() => ctx.close());

  /** GET routes whose 200 response is a page ({ data, totalPages, ... }). */
  const pagedLists = () =>
    Object.entries(doc.paths).flatMap(([path, ops]) => {
      const get = (ops as Record<string, Operation>).get;
      const ok = JSON.stringify(get?.responses?.['200'] ?? {});
      return get && /Page|totalPages/.test(ok) ? [{ path, get }] : [];
    });

  it('finds the paged lists', () => {
    const paths = pagedLists().map(({ path }) => path);
    expect(paths.length).toBeGreaterThanOrEqual(20);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/api/admin/accounts',
        '/api/flight-bookings',
        '/api/hotels/search',
        '/api/itineraries',
        '/api/notifications',
        '/api/posts',
      ]),
    );
  });

  it('shows ?page as optional, at least 1, default 1, on each of them', () => {
    const wrong = pagedLists()
      .filter(({ path }) => !OWN_PAGE_PARAMS.has(path))
      .flatMap(({ path, get }) => {
        const page = get.parameters?.find(
          (p) => p.name === 'page' && p.in === 'query',
        );
        const ok =
          page !== undefined &&
          page.required === false &&
          page.schema?.minimum === 1 &&
          page.schema?.default === 1;
        return ok ? [] : [`${path}: ${JSON.stringify(page ?? 'missing')}`];
      });

    expect(wrong).toEqual([]);
  });
});
