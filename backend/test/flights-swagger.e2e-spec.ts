import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import {
  createFlightsTestContext,
  FlightsTestContext,
} from './flights/context';

type Operation = {
  responses: Record<string, unknown>;
  requestBody?: { content: Record<string, { schema: unknown }> };
};

/** The backend is evaluated through Swagger UI, so check what it will show. */
describe('Swagger for the flights module', () => {
  let ctx: FlightsTestContext;
  let doc: OpenAPIObject;

  beforeAll(async () => {
    ctx = await createFlightsTestContext();
    doc = SwaggerModule.createDocument(ctx.app, new DocumentBuilder().build());
  });
  afterAll(() => ctx.close());

  const operation = (path: string, method: string) =>
    (doc.paths[path] as Record<string, Operation> | undefined)?.[method];

  it.each([
    ['/api/airports', 'get', ['200', '400']],
    ['/api/flights', 'post', ['201', '400', '401', '403', '404', '409']],
    ['/api/flights/search', 'get', ['200', '400']],
    ['/api/flights/{id}', 'get', ['200', '400', '404']],
    ['/api/flights/{id}/seats', 'get', ['200', '400', '404']],
    ['/api/flights/{id}', 'patch', ['200', '400', '401', '403', '404', '409']],
    [
      '/api/flights/{id}/cancel',
      'post',
      ['200', '400', '401', '403', '404', '409'],
    ],
    [
      '/api/flights/{id}/cabins',
      'post',
      ['201', '400', '401', '403', '404', '409'],
    ],
    [
      '/api/flights/{id}/cabins/{cabinId}',
      'patch',
      ['200', '400', '401', '403', '404', '409'],
    ],
    ['/api/airlines', 'post', ['201', '400', '401', '403', '409']],
    ['/api/airlines/{id}', 'get', ['200', '400', '404']],
    [
      '/api/airlines/{id}',
      'patch',
      ['200', '400', '401', '403', '404', '409', '413', '415'],
    ],
    [
      '/api/airlines/{id}/baggage-policy',
      'put',
      ['200', '400', '401', '403', '404'],
    ],
    [
      '/api/airlines/{id}/cancellation-policy',
      'put',
      ['200', '400', '401', '403', '404'],
    ],
    ['/api/airlines/{id}/flights', 'get', ['200', '400', '401', '403', '404']],
  ])('documents %s %s with its responses', (path, method, statuses) => {
    const op = operation(path, method);

    expect(op).toBeDefined();
    expect(Object.keys(op!.responses).sort()).toEqual([...statuses].sort());
  });

  it("documents the logo as Member 6's multipart file field (one file)", () => {
    const content = operation('/api/airlines/{id}', 'patch')!.requestBody!
      .content;
    const form = doc.components!.schemas!.UpdateAirlineFormDto as {
      properties: Record<string, unknown>;
      required?: string[];
    };

    expect(Object.keys(content)).toEqual(
      expect.arrayContaining(['multipart/form-data', 'application/json']),
    );
    expect(form.properties.logo).toMatchObject({
      type: 'array',
      maxItems: 1,
      items: { type: 'string', format: 'binary' },
    });
    expect(form.required ?? []).not.toContain('logo');
  });

  it('documents cabinId as a required query parameter of the seat map (FLT-28)', () => {
    const op = operation('/api/flights/{id}/seats', 'get') as unknown as {
      parameters: { name: string; in: string; required?: boolean }[];
    };

    expect(op.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'cabinId',
          in: 'query',
          required: true,
        }),
        expect.objectContaining({ name: 'id', in: 'path', required: true }),
      ]),
    );
  });

  it("documents the airline flight list's optional status and page", () => {
    const op = operation('/api/airlines/{id}/flights', 'get') as unknown as {
      parameters: { name: string; in: string; required?: boolean }[];
    };

    expect(op.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'id', in: 'path', required: true }),
        expect.objectContaining({
          name: 'status',
          in: 'query',
          required: false,
        }),
        expect.objectContaining({ name: 'page', in: 'query', required: false }),
      ]),
    );
  });

  // DTO property schemas are not checked here: the Swagger CLI plugin that
  // documents them runs in `nest build`, not under ts-jest.

  it('has no write routes for airports', () => {
    expect(Object.keys(doc.paths['/api/airports'])).toEqual(['get']);
  });
});
