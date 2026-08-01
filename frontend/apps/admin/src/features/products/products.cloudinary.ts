import type { UploadSignature } from "./products.types";

// The client-side half of the signed-upload flow: PUT the file straight to Cloudinary using the
// signature the backend minted (`signProductImageUpload`), so the bytes never pass through our
// server — exactly internal/httpapi/photos.go's technician work-photo flow, mirrored here for a
// product photo instead of a booking's.

export interface CloudinaryUploadResult {
  readonly publicId: string;
  /** Cloudinary sends this as a NUMBER; the record-image call needs it as the STRING the
   *  signature was computed over, e.g. "1700000000". */
  readonly version: string;
  readonly signature: string;
}

/**
 * Uploads directly to Cloudinary's REST API — no SDK, just the documented multipart contract for a
 * signed upload. Throws on any non-2xx response or a response missing the fields the subsequent
 * record call needs.
 */
export async function uploadToCloudinary(
  file: File,
  signature: UploadSignature,
): Promise<CloudinaryUploadResult> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", signature.apiKey);
  formData.append("timestamp", String(signature.timestamp));
  formData.append("folder", signature.folder);
  formData.append("signature", signature.signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${signature.cloudName}/image/upload`,
    { method: "POST", body: formData },
  );

  if (!response.ok) {
    throw new Error(`Cloudinary upload failed with status ${response.status}`);
  }

  const body: unknown = await response.json();
  const publicId = readString(body, "public_id");
  const version = readString(body, "version") ?? readNumber(body, "version");
  const uploadSignature = readString(body, "signature");
  if (!publicId || version === undefined || !uploadSignature) {
    throw new Error("Cloudinary's upload response was missing a required field.");
  }

  return { publicId, version: String(version), signature: uploadSignature };
}

function readString(body: unknown, key: string): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

function readNumber(body: unknown, key: string): number | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "number" ? value : undefined;
}
