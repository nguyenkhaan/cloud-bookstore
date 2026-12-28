/** Longest edge sent to Cloudinary. Covers and evidence photos stay sharp; phone photos drop from ~5 MB to a few hundred KB. */
export const MAX_IMAGE_EDGE = 2048
const QUALITY = 0.85
/** Small files are sent as they are; re-encoding them saves little. */
const SKIP_BELOW_BYTES = 400 * 1024

export function fitWithin(width: number, height: number, maxEdge = MAX_IMAGE_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= maxEdge) return { width, height }
  const scale = maxEdge / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * Downscales and re-encodes a photo in the browser before upload, so slow uplinks are not the bottleneck.
 * Falls back to the original file whenever the browser cannot decode it or the result is not smaller.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (file.size < SKIP_BELOW_BYTES || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const size = fitWithin(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) return file
    context.drawImage(bitmap, 0, 0, size.width, size.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', QUALITY))
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file
    const name = file.name.replace(/\.[^.]+$/, '') + '.webp'
    return new File([blob], name, { type: 'image/webp', lastModified: file.lastModified })
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}
