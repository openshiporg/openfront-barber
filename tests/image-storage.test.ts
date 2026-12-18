import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lstat, mkdtemp, open, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Node's test runner isolates this file in its own process. Storage resolves
// its directory at import time, so never load the route before setting it.
test('local storage is created and serves only generated raster names', async () => {
  const previousDir = process.env.UPLOADS_DIR
  const previousBucket = process.env.S3_BUCKET_NAME
  const root = await mkdtemp(path.join(path.resolve(tmpdir()), 'barber-images-'))
  const dir = path.join(root, 'uploads')
  const name = 'storage-regression.webp'
  const file = path.join(dir, name)
  try {
    process.env.UPLOADS_DIR = dir
    delete process.env.S3_BUCKET_NAME
    const { uploadDirectory } = await import('../features/keystone/lib/image-storage')
    assert.equal(uploadDirectory, dir)
    const directory = await lstat(dir)
    assert.ok(directory.isDirectory())
    try {
      const { GET } = await import('../app/api/images/[filename]/route')
      const request = (filename: string) => GET(new Request('https://barber.invalid'), { params: Promise.resolve({ filename }) })
      const bytes = Buffer.from('persistent raster bytes')
      const handle = await open(file, 'wx', 0o600)
      try {
        await handle.writeFile(bytes)
        const response = await request(name)
        assert.equal(response.status, 200)
        assert.equal(response.headers.get('Content-Type'), 'image/webp')
        assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
        for (const invalid of ['../package.json', '%2e%2e%2fsecret.webp', 'active.svg', 'file.html', 'missing.webp']) {
          assert.equal((await request(invalid)).status, 404)
        }
      } finally {
        try {
          const created = await handle.stat()
          const current = await lstat(file)
          assert.ok(current.isFile() && current.dev === created.dev && current.ino === created.ino)
          await unlink(file)
        } finally { await handle.close() }
      }
    } finally {
      const current = await lstat(dir)
      assert.ok(current.isDirectory() && current.dev === directory.dev && current.ino === directory.ino)
      await rmdir(dir)
    }
  } finally {
    if (previousDir === undefined) delete process.env.UPLOADS_DIR
    else process.env.UPLOADS_DIR = previousDir
    if (previousBucket === undefined) delete process.env.S3_BUCKET_NAME
    else process.env.S3_BUCKET_NAME = previousBucket
    await rmdir(root)
  }
})
