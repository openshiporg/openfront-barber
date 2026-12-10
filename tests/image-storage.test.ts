import assert from 'node:assert/strict'
import { test } from 'node:test'
import { writeFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import { GET } from '../app/api/images/[filename]/route'
import { uploadDirectory } from '../features/keystone/lib/image-storage'

const request = (filename: string) => GET(new Request('https://barber.invalid'), { params: Promise.resolve({ filename }) })

test('local storage is created and serves only generated raster names', async () => {
  if (process.env.S3_BUCKET_NAME) return
  const name = 'storage-regression.webp'
  const bytes = Buffer.from('persistent raster bytes')
  await writeFile(path.join(uploadDirectory, name), bytes)
  try {
    const response = await request(name)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Content-Type'), 'image/webp')
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
    for (const invalid of ['../package.json', '%2e%2e%2fsecret.webp', 'active.svg', 'file.html', 'missing.webp']) {
      assert.equal((await request(invalid)).status, 404)
    }
  } finally { await unlink(path.join(uploadDirectory, name)) }
})
