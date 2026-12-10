import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { uploadDirectory } from '@/features/keystone/lib/image-storage'

const types: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }

/** Only generated raster-image names; never expose arbitrary files or active SVG/HTML. */
export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params
  if (process.env.S3_BUCKET_NAME || !/^[a-zA-Z0-9_-]+\.(jpg|png|webp|gif)$/.test(filename)) return new Response(null, { status: 404 })
  try {
    const bytes = await readFile(path.join(uploadDirectory, filename))
    return new Response(bytes, { headers: {
      'Content-Type': types[filename.split('.').pop()!],
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
    } })
  } catch { return new Response(null, { status: 404 }) }
}
