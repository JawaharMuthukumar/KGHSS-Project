/**
 * Make a phone photo small enough to upload: an image over `maxBytes` is redrawn at most 2000 px on its long side as
 * JPEG, lowering the quality until it fits. Other files (PDFs, small images) are returned as they are.
 */
export async function compressImage(file, maxBytes = 2 * 1024 * 1024) {
  if (!file.type.startsWith("image/") || file.size <= maxBytes) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= maxBytes) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  }
  return file; // still too big: the server will say so
}
