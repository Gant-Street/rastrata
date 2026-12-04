/** The installed service: what runs when someone installs Rastrata instead of cloning the repository.
 * One process, for one person on one computer, that serves
 *
 *   /v1 and /api   the application (the same ApplicationHttp the development API uses),
 *   /health        whether it is up, which release, and whether it is still reading the book,
 *   everything else  the web app (see web.ts),
 *
 * on 127.0.0.1 only, with the book, its backups, the owner key and the log in the per-user data
 * directory (see data-directory.ts). It differs from the development API (main.ts) in its defaults,
 * which are the safe ones: the owner lock is ON (the key is made on first run), automatic backups
 * are ON, and nothing listens beyond this computer. */
import { loadOrCreateOwnerKey } from "@rastrata/application/agent/local";
import { chmodSync, readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import {
  type DataPaths,
  DataDirectoryError,
  prepareDataDirectory,
  readSettings,
  resolveDataPaths,
  resolvePort,
  type ResolveOptions,
} from "./data-directory.ts";
import { LOOPBACK_NAMES, Serving } from "./hosted-serving.ts";
import { createLogger, type Logger } from "./log.ts";
import { startLocalApplicationServer, type LocalNetworkOptions } from "./server.ts";
import { VERSION } from "./version.ts";
import { loadWebApp } from "./web.ts";

export const MIN_PASSWORD_LENGTH = 12;

const isLoopbackBind = (bind: string): boolean =>
  bind === "localhost" || bind === "::1" || /^127\./.test(bind);

function readPassword(env: Environment): string | undefined {
  const direct = env.RASTRATA_PASSWORD;
  const file = env.RASTRATA_PASSWORD_FILE?.trim();
  const hasDirect = direct !== undefined && direct.length > 0;
  const hasFile = file !== undefined && file.length > 0;
  if (hasDirect && hasFile)
    throw new DataDirectoryError(
      "Set either RASTRATA_PASSWORD or RASTRATA_PASSWORD_FILE, not both.",
    );
  let secret: string | undefined;
  if (hasFile) {
    if (!isAbsolute(file))
      throw new DataDirectoryError(
        `RASTRATA_PASSWORD_FILE must be an absolute path, and "${file}" is not.`,
      );
    try {
      secret = readFileSync(file, "utf8").replace(/\r?\n$/, "");
    } catch (error) {
      throw new DataDirectoryError(
        `Cannot read RASTRATA_PASSWORD_FILE (${file}): ${(error as NodeJS.ErrnoException).code ?? "read error"}.`,
      );
    }
  } else if (hasDirect) {
    secret = direct.replace(/\r?\n$/, "");
  }
  if (secret !== undefined && secret.length < MIN_PASSWORD_LENGTH)
    throw new DataDirectoryError(
      `RASTRATA_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters. Generate one with: openssl rand -base64 18`,
    );
  return secret;
}

export interface ResolvedNetwork {
  readonly bind: string;
  readonly options: LocalNetworkOptions | null;
  readonly insecureHttpWarning?: string;
}

/** Resolve container / network serving configuration from environment variables. Default loopback
 * installs (`127.0.0.1` with no password) return `options: null` and keep exact loopback behavior. */
export function resolveInstalledNetwork(
  env: Environment,
  log?: (line: string) => void,
): ResolvedNetwork {
  const bind = env.RASTRATA_BIND?.trim() || "127.0.0.1";
  const loopback = isLoopbackBind(bind);
  const password = readPassword(env);
  if (!loopback && password === undefined)
    throw new DataDirectoryError(
      `RASTRATA_PASSWORD (or RASTRATA_PASSWORD_FILE) is required when RASTRATA_BIND listens beyond this computer (${bind}). Generate one with: openssl rand -base64 18`,
    );
  if (loopback && password === undefined) return { bind, options: null };

  const publicOriginRaw =
    env.RASTRATA_PUBLIC_ORIGIN?.trim() ||
    (env.RAILWAY_PUBLIC_DOMAIN?.trim() ? `https://${env.RAILWAY_PUBLIC_DOMAIN.trim()}` : undefined);
  const hosts = (env.RASTRATA_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);
  if (publicOriginRaw) {
    try {
      const parsed = new URL(publicOriginRaw);
      const named = parsed.hostname.toLowerCase();
      if (named && !hosts.some((h) => h.toLowerCase() === named)) hosts.push(named);
    } catch {
      // Let Serving report the exact RASTRATA_PUBLIC_ORIGIN validation message below.
    }
  }
  if (!loopback && hosts.length === 0) hosts.push(...LOOPBACK_NAMES);

  let serving: Serving;
  try {
    serving = new Serving({
      bind,
      ...(hosts.length > 0 ? { allowedHosts: hosts } : {}),
      ...(publicOriginRaw ? { publicOrigin: publicOriginRaw } : {}),
    });
  } catch (error) {
    throw new DataDirectoryError(error instanceof Error ? error.message : String(error));
  }

  const nonLoopbackHttp =
    serving.publicOrigin?.protocol === "http:" &&
    !LOOPBACK_NAMES.includes(serving.publicOrigin.hostname.toLowerCase());
  const secureCookie = !nonLoopbackHttp;
  const insecureHttpWarning = nonLoopbackHttp
    ? `RASTRATA_PUBLIC_ORIGIN (${serving.publicOrigin?.origin}) uses plain HTTP on a non-loopback host; session cookies will be sent without Secure. Put Rastrata behind HTTPS whenever possible.`
    : undefined;

  return {
    bind: serving.bind,
    options: {
      serving,
      password: password as string,
      secureCookie,
      ...(log ? { log } : {}),
    },
    ...(insecureHttpWarning ? { insecureHttpWarning } : {}),
  };
}

type Environment = Readonly<Record<string, string | undefined>>;

export interface InstalledOptions {
  readonly env?: Environment;
  readonly platform?: string;
  readonly home?: string;
  /** The built web app. */
  readonly webDirectory: string;
  /** Replaces the log file, for tests. */
  readonly logger?: Logger;
}

export interface InstalledService {
  readonly url: string;
  readonly port: number;
  readonly paths: DataPaths;
  stop(): Promise<void>;
}

/** The owner key, made on the first run. A key file other users can read is refused, and the
 * message says how to fix it; the key itself is never in a message. */
function ownerKeyFor(path: string): string {
  try {
    return loadOrCreateOwnerKey(path);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("must be private")) {
      const bits = (statSync(path).mode & 0o777).toString(8).padStart(4, "0");
      throw new DataDirectoryError(
        `The owner key file ${path} can be read by other users (mode ${bits}), so the lock would protect nothing. Make it private with: chmod 600 '${path}'`,
      );
    }
    throw new DataDirectoryError(
      `${message}. If you do not recognise ${path}, move it aside and the service will make a new owner key.`,
    );
  }
}

/** Refuse before touching the book if something already listens on the port: a second copy of the
 * service, or another program. Opening the database of a service that is running would be the
 * worse way to find out. */
async function requireFreePort(port: number, hostname = "127.0.0.1"): Promise<void> {
  if (port === 0) return;
  try {
    Bun.listen({ hostname, port, socket: { data() {} } }).stop(true);
  } catch {
    throw new DataDirectoryError(
      `Port ${port} is already in use: another copy of Rastrata or another program is listening there. Run 'rastrata status' to see whether Rastrata is already running, or choose another port with 'rastrata install --port N' (or RASTRATA_API_PORT).`,
    );
  }
}

/** The book, its write-ahead files and the file the process's own output goes to are private to the
 * user even where the directory around them is not: SQLite makes the book readable by everyone
 * unless told otherwise, and the login item opens the output file with its own permissions. */
function keepPrivate(paths: DataPaths): void {
  const { database, stdioLog } = paths;
  for (const file of [database, `${database}-wal`, `${database}-shm`, stdioLog])
    try {
      if ((statSync(file).mode & 0o077) !== 0) chmodSync(file, 0o600);
    } catch {
      // Not there yet: the umask below makes it private when it is created.
    }
}

/** Start the service. Everything this process creates (the book, its backups, exports and logs) is
 * for its user only, so the umask is 077 from here until the service stops. */
export async function startInstalledService(options: InstalledOptions): Promise<InstalledService> {
  const previousUmask = process.umask(0o077);
  try {
    return await begin(options, () => process.umask(previousUmask));
  } catch (error) {
    process.umask(previousUmask);
    throw error;
  }
}

async function begin(options: InstalledOptions, restore: () => void): Promise<InstalledService> {
  const env = options.env ?? process.env;
  const place: ResolveOptions = {
    env,
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.home ? { home: options.home } : {}),
  };
  // The settings file lives in the data directory, so the directory is found first, then the file
  // read, then every path worked out again with it (a backup folder moved elsewhere).
  const settings = readSettings(resolveDataPaths(place).config);
  const paths = resolveDataPaths({ ...place, settings });
  const prepared = prepareDataDirectory(paths);
  keepPrivate(paths);
  const log = options.logger ?? createLogger({ file: paths.serviceLog });
  log.info(`Starting Rastrata ${VERSION}`);
  for (const warning of prepared.warnings) log.warn(warning);

  const ownerKey = ownerKeyFor(paths.ownerKey);
  const network = resolveInstalledNetwork(env, (line) => log.info(line));
  if (network.insecureHttpWarning) log.warn(network.insecureHttpWarning);
  const port = resolvePort(env, settings);
  await requireFreePort(port, network.bind);
  const web = await loadWebApp(options.webDirectory);
  if (!web)
    log.warn(
      `There is no web app in ${options.webDirectory}: only the API is served. Build it with: bun run --cwd apps/web build`,
    );
  if (network.options && web && !web.signIn)
    throw new DataDirectoryError(
      `The web app in ${options.webDirectory} is missing signin.html and cannot be served in password-protected network mode.`,
    );
  const backups = env.RASTRATA_BACKUPS !== "off";
  if (!backups) log.warn("Automatic backups are turned off by RASTRATA_BACKUPS=off.");

  const application = await startLocalApplicationServer({
    path: paths.database,
    port,
    ownerKey,
    backups,
    // The daily bank feed sync stays off until the owner turns it on (bankfeed.settings).
    bankfeed: env.RASTRATA_BANKFEED !== "off",
    web,
    health: { service: "rastrata", version: VERSION },
    safety: { backupDirectory: paths.backups, exportDirectory: paths.exports },
    // The first read of a big book takes a while: do it now, while nobody is waiting (see warmup.ts).
    warmUp: { logger: log },
    ...(network.options ? { network: network.options } : {}),
  });
  const url = network.options
    ? (network.options.serving.publicOrigin?.href ??
      `http://${network.options.serving.bind}:${application.server.port}/`)
    : `http://127.0.0.1:${application.server.port}/`;
  log.info(
    network.options
      ? `Listening on http://${network.options.serving.bind}:${application.server.port}/ (network mode; password sign-in required)`
      : `Listening on ${url} (this computer only)`,
  );
  log.info(`Data directory ${paths.directory}; the book is ${paths.database}`);
  log.info(`Owner lock: on. The owner key is in ${paths.ownerKey}`);
  log.info(
    backups ? `Backups: automatic, kept in ${paths.backups}` : "Backups: automatic backups are off",
  );
  if (web) log.info(`Web app: ${web.files} files from ${options.webDirectory}`);

  let stopping: Promise<void> | null = null;
  return {
    url,
    port: application.server.port as number,
    paths,
    stop() {
      stopping ??= (async () => {
        log.info("Stopping: taking a last backup and closing the book");
        try {
          await application.stop();
          log.info("Stopped");
        } catch (error) {
          log.error("Stopping failed", error);
          throw error;
        } finally {
          restore();
        }
      })();
      return stopping;
    },
  };
}
