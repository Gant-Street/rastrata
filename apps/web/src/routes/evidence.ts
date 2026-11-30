import type { EvidenceFileData } from "@rastrata/ui";
import { ambientFetch } from "../ambient";
import type { ApplicationFetch } from "../application-client";
import { announceSignInRequired, SESSION_ENDED_MESSAGE } from "../session";

function parseDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const quoted = /filename="([^"]+)"/i.exec(header);
  if (quoted?.[1]) return quoted[1];
  const bare = /filename=([^;\s]+)/i.exec(header);
  return bare?.[1] ?? null;
}

/** Fetch an attached receipt, invoice, or check image through the active workspace session
 * (`ambientFetch` attaches the hosted Bearer JWT automatically). */
export async function loadEvidenceFile(
  sha256: string,
  fetcher: ApplicationFetch = ambientFetch,
): Promise<EvidenceFileData> {
  let response: Response;
  try {
    response = await fetcher(`/v1/evidence/${encodeURIComponent(sha256)}`, {
      method: "GET",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error("Could not reach the server to load this file. Try again.");
  }

  if (response.status === 401) {
    announceSignInRequired();
    throw new Error(SESSION_ENDED_MESSAGE);
  }
  if (!response.ok) {
    let message = "This file could not be loaded.";
    try {
      const parsed = (await response.json()) as { error?: { message?: unknown } };
      if (typeof parsed.error?.message === "string" && parsed.error.message.trim()) {
        message = parsed.error.message;
      }
    } catch {
      // Fall back to default message when body is not JSON.
    }
    throw new Error(message);
  }

  const mediaType =
    (response.headers.get("content-type") ?? "application/octet-stream").split(";")[0]?.trim() ||
    "application/octet-stream";
  const filename =
    parseDispositionFilename(response.headers.get("content-disposition")) ??
    `receipt-${sha256.slice(0, 12)}`;
  const blob = await response.blob();
  return { blob, mediaType, filename };
}
