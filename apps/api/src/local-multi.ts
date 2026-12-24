import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ApplicationHttp, MAX_UPLOAD_BYTES } from "@rastrata/application/http";
import { createLegacyBookHandler } from "@rastrata/application/legacy-http";
import { LocalBookService } from "@rastrata/application/local";
import { BUSINESS_PERMISSIONS } from "@rastrata/application/schema";

export interface LocalBusinessEntry {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly file: string;
}

interface LocalManifest {
  readonly activeId?: string;
  readonly businesses: readonly LocalBusinessEntry[];
}

interface LoadedBusiness {
  readonly entry: LocalBusinessEntry;
  readonly service: LocalBookService;
  readonly http: ApplicationHttp;
  readonly legacy: (request: Request) => Promise<Response>;
}

/** Local multi-business server for previewing multiple isolated SQLite books (e.g. Holding LLC,
 * Studio LLC, SaaS LLC) behind one loopback port, with live business switching and cross-business
 * read routing via the `X-Rastrata-Business` header. */
export async function startLocalMultiBusinessServer(options: {
  readonly directory: string;
  readonly port: number;
  readonly ownerKey?: string;
}) {
  const dir = resolve(options.directory);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as LocalManifest;
  if (!Array.isArray(manifest.businesses) || manifest.businesses.length === 0) {
    throw new Error(`No businesses declared in ${join(dir, "manifest.json")}`);
  }

  const loaded = new Map<string, LoadedBusiness>();
  for (const entry of manifest.businesses) {
    const service = await LocalBookService.open(resolve(dir, entry.file));
    const http = new ApplicationHttp(service, {
      bookId: service.bookId,
      permissions: BUSINESS_PERMISSIONS,
      ...(options.ownerKey ? { ownerKey: options.ownerKey } : {}),
    });
    const legacy = createLegacyBookHandler(service);
    loaded.set(entry.id, { entry, service, http, legacy });
  }

  const firstBusiness = manifest.businesses[0];
  if (!firstBusiness) {
    throw new Error(`No businesses declared in ${join(dir, "manifest.json")}`);
  }
  let activeId =
    manifest.activeId && loaded.has(manifest.activeId) ? manifest.activeId : firstBusiness.id;

  const resolveBusiness = (request: Request): LoadedBusiness => {
    const requested = request.headers.get("x-rastrata-business")?.trim();
    const found = requested ? loaded.get(requested) : undefined;
    if (found) return found;
    const active = loaded.get(activeId);
    if (!active) throw new Error(`Active business "${activeId}" is not loaded`);
    return active;
  };

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: options.port,
    maxRequestBodySize: MAX_UPLOAD_BYTES,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/health") {
        return Response.json({
          ok: true,
          mode: "local-multi",
          activeId,
          businesses: manifest.businesses.map((b) => ({ id: b.id, name: b.name, slug: b.slug })),
        });
      }
      if (url.pathname === "/api/local/businesses" && request.method === "GET") {
        return Response.json({
          activeId,
          businesses: manifest.businesses.map((b) => ({
            id: b.id,
            name: b.name,
            slug: b.slug,
            role: "owner",
            state: "ready",
          })),
        });
      }
      if (url.pathname === "/api/local/select" && request.method === "POST") {
        const body = (await request.json().catch(() => ({}))) as { id?: string };
        if (!body.id || !loaded.has(body.id)) {
          return Response.json({ error: "Business not found" }, { status: 404 });
        }
        activeId = body.id;
        return Response.json({ ok: true, activeId });
      }
      const target = resolveBusiness(request);
      if (url.pathname.startsWith("/v1/")) {
        return target.http.fetch(request);
      }
      if (url.pathname.startsWith("/api/")) {
        return target.legacy(request);
      }
      return new Response("Not found", { status: 404 });
    },
  });

  return {
    server,
    async stop() {
      await server.stop(true);
      for (const item of loaded.values()) item.service.close();
    },
  };
}
