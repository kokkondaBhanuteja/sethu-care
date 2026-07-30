// Shrink a camera photo before uploading it.
//
// WHY THIS IS NOT OPTIONAL. A modern phone camera produces a 12-megapixel JPEG of three to six megabytes.
// A technician standing in a stairwell on a rural 3G connection is the person uploading it, and the
// difference between 4 MB and 200 kB is the difference between an upload that finishes and one that
// times out with the job stuck. The photo is evidence that work happened, not a portfolio piece — 1600px
// is far more than enough to show a cleaned coil or a fitted part.

/** Longest edge, in pixels, after downscaling. */
const MAX_EDGE = 1600;

/** JPEG quality. 0.8 is where further reduction starts to show on photos of physical objects. */
const QUALITY = 0.8;

/**
 * Downscale an image file to at most MAX_EDGE on its longest side.
 *
 * Returns the ORIGINAL file unchanged if anything goes wrong — an unreadable image, a browser without
 * canvas, a decode failure. A slightly slow upload beats a technician who cannot record their work at all
 * because a resize step failed.
 */
export async function downscaleImage(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));

    // Already small enough. Re-encoding would cost quality for no size saving.
    if (scale >= 1) {
      bitmap.close();
      return file;
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);

    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }

    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", QUALITY);
    });

    return blob ?? file;
  } catch {
    return file;
  }
}
