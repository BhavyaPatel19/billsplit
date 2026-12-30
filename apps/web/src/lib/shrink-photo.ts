/** Longest side of a shrunk photo. The worker stores at most 2000 px, so nothing it uses is lost. */
export const SHRINK_MAX_PX = 2560;
/** Photos this small upload quickly as they are. */
export const SHRINK_OVER_BYTES = 2 * 1024 * 1024;
const JPEG_QUALITY = 0.9;

/** The size that fits inside a square of `max`, keeping the shape and never enlarging. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Decodes a photo (upright, whatever its EXIF orientation) and re-encodes it as a JPEG. */
async function encodeJpeg(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, SHRINK_MAX_PX);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // JPEG has no transparency; without this, clear areas of a PNG would turn black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
  } finally {
    bitmap.close();
    // iOS Safari limits total canvas memory, so give it back right away.
    canvas.width = canvas.height = 0;
  }
}

/**
 * Makes a phone photo quick to upload: large ones are scaled down, and formats the server does
 * not take (HEIC) become JPEG when this browser can read them. Anything that cannot be converted
 * comes back unchanged, for the usual checks to accept or refuse.
 */
export async function shrinkPhoto(
  file: File,
  { accepted, encode = encodeJpeg }: { accepted: boolean; encode?: typeof encodeJpeg },
): Promise<File> {
  if (file.size === 0 || (accepted && file.size <= SHRINK_OVER_BYTES)) return file;
  // An unaccepted file is only worth decoding if it could be a photo; phones may omit HEIC's type.
  if (!accepted && file.type && !file.type.startsWith("image/")) return file;
  let blob: Blob | null;
  try {
    blob = await encode(file);
  } catch {
    return file;
  }
  if (!blob || blob.type !== "image/jpeg") return file;
  if (accepted && blob.size >= file.size) return file;
  return new File([blob], `${file.name.replace(/\.[^.]*$/, "")}.jpg`, { type: "image/jpeg" });
}
