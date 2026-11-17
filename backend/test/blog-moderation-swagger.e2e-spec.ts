import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { createTestContext, TestContext } from './helpers';

type Operation = { responses: Record<string, unknown> };

/** The backend is evaluated through Swagger UI, so check what it will show. */
describe('Swagger for the blog and moderation modules', () => {
  let ctx: TestContext;
  let doc: OpenAPIObject;

  beforeAll(async () => {
    ctx = await createTestContext();
    doc = SwaggerModule.createDocument(ctx.app, new DocumentBuilder().build());
  });
  afterAll(() => ctx.close());

  const operation = (path: string, method: string) =>
    (doc.paths[path] as Record<string, Operation> | undefined)?.[method];

  it.each([
    // Posts and public browsing
    ['/api/posts', 'post', ['201', '400', '401', '403']],
    ['/api/posts', 'get', ['200', '400']],
    ['/api/posts/mine', 'get', ['200', '400', '401', '403']],
    ['/api/posts/{id}', 'get', ['200', '400', '404']],
    ['/api/posts/{id}', 'patch', ['200', '400', '401', '403', '404']],
    ['/api/posts/{id}', 'delete', ['204', '400', '401', '403', '404']],
    ['/api/tags/{tag}/posts', 'get', ['200', '400']],
    ['/api/authors/{id}', 'get', ['200', '400', '404']],
    // Comments and likes
    ['/api/posts/{id}/comments', 'post', ['201', '400', '401', '403', '404']],
    ['/api/posts/{id}/comments', 'get', ['200', '400', '404']],
    ['/api/comments/{id}', 'patch', ['200', '400', '401', '403', '404']],
    ['/api/comments/{id}', 'delete', ['204', '400', '401', '403', '404']],
    [
      '/api/posts/{id}/like',
      'post',
      ['201', '400', '401', '403', '404', '409'],
    ],
    ['/api/posts/{id}/like', 'delete', ['200', '400', '401', '403', '404']],
    // Reports and content moderation
    ['/api/reports', 'post', ['201', '400', '401', '403', '404', '409']],
    ['/api/admin/reports', 'get', ['200', '400', '401', '403']],
    [
      '/api/admin/reports/{id}',
      'patch',
      ['200', '400', '401', '403', '404', '409'],
    ],
    [
      '/api/admin/content/{type}/{id}/hide',
      'patch',
      ['204', '400', '401', '403', '404', '409'],
    ],
    [
      '/api/admin/content/{type}/{id}',
      'delete',
      ['204', '400', '401', '403', '404'],
    ],
  ])('documents %s %s with its responses', (path, method, statuses) => {
    const op = operation(path, method);

    expect(op).toBeDefined();
    expect(Object.keys(op!.responses).sort()).toEqual([...statuses].sort());
  });

  it('documents no 501 any more: reviews and itineraries are connected', () => {
    const ours = [
      '/api/posts',
      '/api/comments',
      '/api/tags',
      '/api/authors',
      '/api/reports',
      '/api/admin/reports',
      '/api/admin/content',
    ];
    const documented = Object.entries(doc.paths)
      .filter(([path]) => ours.some((prefix) => path.startsWith(prefix)))
      .flatMap(([, item]) =>
        Object.values(item as Record<string, Operation>).flatMap((op) =>
          Object.keys(op.responses),
        ),
      );

    expect(documented).not.toContain('501');
  });

  it('has no write routes for the public author page', () => {
    expect(Object.keys(doc.paths['/api/authors/{id}'])).toEqual(['get']);
  });
});
