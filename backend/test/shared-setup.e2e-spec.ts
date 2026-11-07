import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createTestContext, TestContext } from './helpers';

/** Shared app setup owned by Member 6: uploaded files are served by URL (GEN-08). */
describe('Shared setup (e2e)', () => {
  let ctx: TestContext;
  let dir: string;
  const previous = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'uploads-'));
    writeFileSync(join(dir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(join(dir, '.secret'), 'hidden');
    process.env.UPLOAD_DIR = dir;
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx?.close();
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previous;
  });

  it('serves an uploaded file at /uploads, without login', async () => {
    const res = await ctx.http().get('/uploads/logo.png').expect(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('does not serve uploads under /api', async () => {
    await ctx.http().get('/api/uploads/logo.png').expect(404);
  });

  it('returns the shared 404 shape for a missing file', async () => {
    const res = await ctx.http().get('/uploads/missing.png').expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, error: 'Not Found' });
  });

  it('does not serve hidden files or list the folder', async () => {
    await ctx.http().get('/uploads/.secret').expect(404);
    await ctx.http().get('/uploads/').expect(404);
  });
});
