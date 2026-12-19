import { randomUUID } from "node:crypto";
import { AwsClient } from "aws4fetch";

// Object storage for room-type photos (Cloudflare R2, S3-compatible). When the
// R2_* env is set, uploaded images are stored in the bucket and we keep only the
// public URL; otherwise the caller falls back to inline base64 (the MVP path),
// so the feature works with or without R2 configured.
//
// Env:
//   R2_ACCOUNT_ID        Cloudflare account id
//   R2_ACCESS_KEY_ID     R2 S3 API token access key
//   R2_SECRET_ACCESS_KEY R2 S3 API token secret
//   R2_BUCKET            bucket name
//   R2_PUBLIC_BASE_URL   public base, e.g. https://cdn.alojaneo.com (or the
//                        bucket's r2.dev URL) — the bucket must allow public reads

const {
  R2_ACCOUNT_ID,
  R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY,
  R2_BUCKET,
  R2_PUBLIC_BASE_URL,
} = process.env;

export function r2Configured(): boolean {
  return Boolean(
    R2_ACCOUNT_ID &&
      R2_ACCESS_KEY_ID &&
      R2_SECRET_ACCESS_KEY &&
      R2_BUCKET &&
      R2_PUBLIC_BASE_URL,
  );
}

let client: AwsClient | null = null;
function aws(): AwsClient {
  if (!client) {
    client = new AwsClient({
      accessKeyId: R2_ACCESS_KEY_ID!,
      secretAccessKey: R2_SECRET_ACCESS_KEY!,
      service: "s3",
      region: "auto",
    });
  }
  return client;
}

const objectUrl = (key: string) =>
  `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}/${encodeURI(key)}`;

export function publicUrl(key: string): string {
  return `${R2_PUBLIC_BASE_URL!.replace(/\/+$/, "")}/${encodeURI(key)}`;
}

// Parse a `data:[<mime>][;base64],<data>` URL into bytes + content type + a file
// extension. Returns null if it isn't a data URL.
const DATA_URL_RE = /^data:([^;,]*)(;base64)?,([\s\S]*)$/;
export function parseDataUrl(
  input: string,
): { bytes: Buffer; contentType: string; ext: string } | null {
  const m = DATA_URL_RE.exec(input);
  if (!m) return null;
  const contentType = m[1] || "application/octet-stream";
  const bytes = m[2]
    ? Buffer.from(m[3], "base64")
    : Buffer.from(decodeURIComponent(m[3]), "utf8");
  const ext = (contentType.split("/")[1] ?? "bin").split("+")[0] || "bin";
  return { bytes, contentType, ext };
}

// A stable, unguessable object key under the hotel + room type.
export function photoKey(
  hotelId: string,
  roomTypeId: string,
  ext: string,
): string {
  return `room-types/${hotelId}/${roomTypeId}/${randomUUID()}.${ext}`;
}

export async function uploadObject(
  key: string,
  bytes: Buffer,
  contentType: string,
): Promise<void> {
  const res = await aws().fetch(objectUrl(key), {
    method: "PUT",
    // Plain Uint8Array view satisfies fetch's BodyInit (Node Buffer's generic
    // type doesn't narrow cleanly).
    body: new Uint8Array(bytes),
    headers: {
      "content-type": contentType,
      // Immutable: keys are random, so photos can be cached hard at the edge.
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`R2 upload failed (${res.status}): ${text.slice(0, 200)}`);
  }
}

// Best-effort delete; a missing object (404) is treated as success.
export async function deleteObject(key: string): Promise<void> {
  const res = await aws().fetch(objectUrl(key), { method: "DELETE" });
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => "");
    throw new Error(`R2 delete failed (${res.status}): ${text.slice(0, 200)}`);
  }
}
