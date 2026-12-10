import path from 'node:path'
import { mkdirSync } from 'node:fs'
import type { StorageConfig } from '@keystone-6/core/types'

/** Public business photos. Mount this directory on durable disk in production. */
export const uploadDirectory = path.resolve(process.env.UPLOADS_DIR || 'uploads')
if (!process.env.S3_BUCKET_NAME) mkdirSync(uploadDirectory, { recursive: true })

export const imageStorage: StorageConfig = process.env.S3_BUCKET_NAME ? {
  kind: 's3', type: 'image',
  bucketName: process.env.S3_BUCKET_NAME,
  region: process.env.S3_REGION || 'us-east-1',
  accessKeyId: process.env.S3_ACCESS_KEY_ID,
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  endpoint: process.env.S3_ENDPOINT,
  signed: { expiry: 3600 },
  forcePathStyle: !process.env.S3_ENDPOINT?.includes('storageapi.dev'),
} : {
  kind: 'local', type: 'image', storagePath: uploadDirectory,
  generateUrl: (file) => `/api/images${file}`,
  serverRoute: null,
}
