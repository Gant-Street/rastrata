import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import { productVersion } from "../tooling/build-service.ts";
import {
  buildCliPackage,
  buildPackage,
  CLI_PLATFORMS,
  hostPlatform,
  parsePlatform,
  platformName,
} from "../tooling/package.ts";

// The command line on its own (`bun run package --cli-only`): what a person or an agent who works on a hosted workspace installs. It is built for real, unpacked with the system's tar into a home
// directory of its own and installed by its own install.sh, which must put the one program in place, say what to do next, and refuse a package that is not the one that was built.

const version = productVersion();
const workspace = mkdtempSync(join(tmpdir(), "rastrata-cli-package-test-"));
const host = hostPlatform();
let built: Awaited<ReturnType<typeof buildCliPackage>>;

beforeAll(async () => {
  built = await buildCliPackage({ outDirectory: join(workspace, "dist") });
}, 300_000);
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

const run = (command: string[], options: { cwd?: string; env?: Record<string, string> } = {}) => {
  const done = Bun.spawnSync(command, {
    ...(options.cwd ? { cwd: options.cwd } : {}),
    env: { PATH: process.env.PATH ?? "", ...options.env },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: done.exitCode, out: done.stdout.toString(), err: done.stderr.toString() };
};

/** The package unpacked in a folder of its own. */
function unpack(label: string): string {
  const folder = join(workspace, `unpacked-${label}`);
  mkdirSync(folder, { recursive: true });
  expect(run(["tar", "-xzf", built.archive, "-C", folder]).code).toBe(0);
  return join(folder, built.name);
}

test("the command line is a package of its own: one program, an installer, a README, the version, the platform and the checksums, and nothing of the service", () => {
  expect(built.name).toBe(`rastrata-cli-${version}-${platformName(host)}`);
  const listed = run(["tar", "-tzf", built.archive]).out.split("\n").filter(Boolean).sort();
  expect(listed).toEqual(
    [
      `${built.name}/`,
      `${built.name}/PLATFORM`,
      `${built.name}/README.txt`,
      `${built.name}/SHA256SUMS`,
      `${built.name}/VERSION`,
      `${built.name}/bin/`,
      `${built.name}/bin/rastrata`,
      `${built.name}/install.sh`,
    ].sort(),
  );
  // The service, its templates and the web app are not in it: this is for a person whose books are on app.rastrata.com.
  expect(listed.join("\n")).not.toContain("rastrata-service");
  expect(listed.join("\n")).not.toContain("templates");
  // A command line is a few megabytes, not the service's tens.
  expect(statSync(built.archive).size).toBeLessThan(15 * 1048576);
  const checksum = readFileSync(built.checksumFile, "utf8").trim();
  expect(checksum).toBe(`${built.sha256}  ${built.name}.tar.gz`);
});

test("the same inputs are the same bytes", async () => {
  const again = await buildCliPackage({ outDirectory: join(workspace, "dist-again") });
  expect(again.sha256).toBe(built.sha256);
}, 300_000);

test("install.sh puts the program in the home directory and nothing else, says what to do next, and the program runs and says its release", () => {
  const top = unpack("install");
  const home = join(workspace, "home-install");
  mkdirSync(home, { recursive: true });
  const installed = run(["sh", join(top, "install.sh")], { env: { HOME: home } });
  expect(installed.code, installed.err).toBe(0);
  const program = join(home, ".local/bin/rastrata");
  expect(existsSync(program)).toBe(true);
  expect(statSync(program).mode & 0o111).not.toBe(0);
  expect(run([program, "version"]).out).toContain(version);
  // What it says is what to do on a hosted workspace.
  expect(installed.out).toContain("rastrata login");
  expect(installed.out).toContain("rastrata connect <CODE>");
  // Nothing was set up besides the program: no service, no login item, no data directory.
  const made = run(["find", home, "-mindepth", "1", "-not", "-path", `${home}/.local*`]).out.trim();
  expect(made).toBe("");
  // Installing again over it works.
  expect(run(["sh", join(top, "install.sh")], { env: { HOME: home } }).code).toBe(0);
});

test("the program is the command line on its own: it goes to the hosted service, has no local service to look after, and says so in plain words", () => {
  const top = unpack("edition");
  const home = join(workspace, "home-edition");
  mkdirSync(home, { recursive: true });
  expect(run(["sh", join(top, "install.sh")], { env: { HOME: home } }).code).toBe(0);
  const program = join(home, ".local/bin/rastrata");
  const env = { HOME: home };
  // Its help is about a hosted workspace, and lists nothing that looks after a service on this computer.
  const help = run([program, "help"], { env }).out;
  expect(help).toContain("Hosted books: https://app.rastrata.com");
  expect(help).toContain("rastrata help all");
  expect(help).toContain("\n  login ");
  expect(help).toContain("\n  connect ");
  expect(help).not.toContain("LOCAL SERVICE");
  const fullHelp = run([program, "help", "all"], { env }).out;
  expect(fullHelp).toContain("(default https://app.rastrata.com)");
  for (const looksAfterAService of [
    "\n  start ",
    "\n  install ",
    "\n  restore ",
    "\n  bankfeed ",
    "\n  tokens ",
    "Start the Bun service",
  ]) {
    expect(help).not.toContain(looksAfterAService);
    expect(fullHelp).not.toContain(looksAfterAService);
  }
  expect(fullHelp).toContain("\n  agent status ");
  // A command that does look after a service answers in one sentence and sends nobody to a command it does not have.
  for (const args of [
    ["start"],
    ["stop"],
    ["logs"],
    ["backup", "create"],
    ["tokens", "list"],
    ["bankfeed", "status"],
  ]) {
    const label = args.join(" ");
    const answered = run([program, ...args], { env });
    expect(answered.code, label).toBe(2);
    expect(answered.err, label).toContain(
      `rastrata ${label} is not part of the command line on its own`,
    );
    expect(answered.err, label).toContain("https://app.rastrata.com/");
    expect(answered.out, label).toContain('"code":"not_in_this_package"');
  }
  // Hosted status, open, uninstall preview, and flag hints work natively on the command line on its own.
  const openPrinted = run([program, "open", "--print"], { env });
  expect(openPrinted.code, openPrinted.err).toBe(0);
  expect(openPrinted.out).toContain("https://app.rastrata.com");
  const statusOut = run([program, "status"], { env });
  expect(statusOut.code, statusOut.err).toBe(3);
  expect(statusOut.out).toContain('"authenticated":false');
  const uninstallDry = run([program, "uninstall", "--dry-run"], { env });
  expect(uninstallDry.code, uninstallDry.err).toBe(0);
  expect(uninstallDry.out).toContain('"dryRun":true');
  const flagHint = run([program, "--update"], { env });
  expect(flagHint.code).toBe(2);
  expect(flagHint.err).toContain('did you mean "rastrata update"');
  // Nothing was made on the computer by asking.
  expect(run(["find", home, "-mindepth", "1", "-not", "-path", `${home}/.local*`]).out.trim()).toBe(
    "",
  );
});

test("a package that is not the one that was built is refused, and nothing is installed", () => {
  // A program that was changed.
  const changed = unpack("changed");
  writeFileSync(
    join(changed, "bin/rastrata"),
    `${readFileSync(join(changed, "bin/rastrata"), "latin1")}x`,
    "latin1",
  );
  const homeChanged = join(workspace, "home-changed");
  mkdirSync(homeChanged, { recursive: true });
  const refused = run(["sh", join(changed, "install.sh")], { env: { HOME: homeChanged } });
  expect(refused.code).not.toBe(0);
  expect(refused.err).toContain("SHA256SUMS");
  expect(existsSync(join(homeChanged, ".local/bin/rastrata"))).toBe(false);

  // A package for another kind of computer.
  const other = unpack("other");
  writeFileSync(join(other, "PLATFORM"), host.os === "darwin" ? "linux-amd64\n" : "darwin-arm64\n");
  const homeOther = join(workspace, "home-other");
  mkdirSync(homeOther, { recursive: true });
  const wrong = run(["sh", join(other, "install.sh")], { env: { HOME: homeOther } });
  expect(wrong.code).not.toBe(0);
  expect(wrong.err).toContain("this package is for");
  expect(existsSync(join(homeOther, ".local/bin/rastrata"))).toBe(false);
});

function readZip(
  archive: Buffer,
): Map<string, { directory: boolean; data: Buffer; flags: number }> {
  const eocdOffset = archive.length - 22;
  expect(archive.readUInt32LE(eocdOffset)).toBe(0x06054b50);
  const totalEntries = archive.readUInt16LE(eocdOffset + 10);
  const centralSize = archive.readUInt32LE(eocdOffset + 12);
  const centralOffset = archive.readUInt32LE(eocdOffset + 16);
  expect(centralOffset + centralSize).toBe(eocdOffset);

  const entries = new Map<string, { directory: boolean; data: Buffer; flags: number }>();
  let cursor = centralOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    expect(archive.readUInt32LE(cursor)).toBe(0x02014b50);
    const flags = archive.readUInt16LE(cursor + 8);
    const method = archive.readUInt16LE(cursor + 10);
    const expectedCrc = archive.readUInt32LE(cursor + 16);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const uncompressedSize = archive.readUInt32LE(cursor + 24);
    const nameLen = archive.readUInt16LE(cursor + 28);
    const extraLen = archive.readUInt16LE(cursor + 30);
    const commentLen = archive.readUInt16LE(cursor + 32);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const name = archive.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    expect(archive.readUInt32LE(localOffset)).toBe(0x04034b50);
    const localFlags = archive.readUInt16LE(localOffset + 6);
    expect(localFlags & 0x0008).toBe(0);
    expect(localFlags).toBe(flags);
    expect(archive.readUInt16LE(localOffset + 8)).toBe(method);
    expect(archive.readUInt32LE(localOffset + 14)).toBe(expectedCrc);
    expect(archive.readUInt32LE(localOffset + 18)).toBe(compressedSize);
    expect(archive.readUInt32LE(localOffset + 22)).toBe(uncompressedSize);
    const localNameLen = archive.readUInt16LE(localOffset + 26);
    const localExtraLen = archive.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const payload = archive.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? Buffer.from(payload) : inflateRawSync(payload);
    expect(data.length).toBe(uncompressedSize);
    expect(data.length > 0 ? crc32(data) >>> 0 : 0).toBe(expectedCrc);
    entries.set(name, { directory: name.endsWith("/"), data, flags });
  }
  expect(cursor).toBe(eocdOffset);
  return entries;
}

test("it is built for every computer an agent runs on, from this one: a cross-compile with no C toolchain", async () => {
  expect(CLI_PLATFORMS.map(platformName)).toEqual([
    "darwin-arm64",
    "darwin-amd64",
    "linux-arm64",
    "linux-amd64",
    "windows-amd64",
    "windows-arm64",
  ]);
  const other = CLI_PLATFORMS.find(
    (platform) => platform.os !== "windows" && platformName(platform) !== platformName(host),
  );
  expect(other).toBeDefined();
  const foreign = await buildCliPackage({
    outDirectory: join(workspace, "dist-foreign"),
    ...(other ? { platform: other } : {}),
  });
  expect(foreign.name).toBe(`rastrata-cli-${version}-${other ? platformName(other) : ""}`);
  const top = join(workspace, "unpacked-foreign");
  mkdirSync(top, { recursive: true });
  expect(run(["tar", "-xzf", foreign.archive, "-C", top]).code).toBe(0);
  expect(readFileSync(join(top, foreign.name, "PLATFORM"), "utf8").trim()).toBe(
    other ? platformName(other) : "",
  );
}, 300_000);

test("Windows CLI packages are deterministic .zip archives with PE binaries, install.ps1, README.txt, and verified SHA256SUMS", async () => {
  expect(parsePlatform("windows-amd64")).toEqual({ os: "windows", arch: "amd64" });
  expect(parsePlatform("windows-x64")).toEqual({ os: "windows", arch: "amd64" });
  expect(parsePlatform("windows-arm64")).toEqual({ os: "windows", arch: "arm64" });

  // The local self-hosted service package remains macOS/Linux only.
  await expect(
    buildPackage({
      outDirectory: join(workspace, "dist-win-service"),
      platform: parsePlatform("windows-amd64"),
    }),
  ).rejects.toThrow("--cli-only");

  const win = await buildCliPackage({
    outDirectory: join(workspace, "dist-win-1"),
    platform: parsePlatform("windows-amd64"),
  });
  expect(win.name).toBe(`rastrata-cli-${version}-windows-amd64`);
  expect(basename(win.archive)).toBe(`${win.name}.zip`);
  expect(basename(win.checksumFile)).toBe(`${win.name}.zip.sha256`);
  expect(statSync(win.archive).size).toBeLessThan(15 * 1048576);
  expect(readFileSync(win.checksumFile, "utf8")).toBe(`${win.sha256}  ${win.name}.zip\n`);

  const archiveBytes = readFileSync(win.archive);
  expect(createHash("sha256").update(archiveBytes).digest("hex")).toBe(win.sha256);

  // Two builds from the same inputs produce identical bytes.
  const again = await buildCliPackage({
    outDirectory: join(workspace, "dist-win-2"),
    platform: parsePlatform("windows-amd64"),
  });
  expect(again.sha256).toBe(win.sha256);
  expect(readFileSync(again.archive).equals(archiveBytes)).toBe(true);

  if (Bun.which("unzip")) {
    const tested = run(["unzip", "-t", win.archive]);
    expect(tested.code, tested.err).toBe(0);
  }

  const entries = readZip(archiveBytes);
  expect([...entries.keys()]).toEqual(
    [
      `${win.name}/`,
      `${win.name}/PLATFORM`,
      `${win.name}/README.txt`,
      `${win.name}/SHA256SUMS`,
      `${win.name}/VERSION`,
      `${win.name}/bin/`,
      `${win.name}/bin/rastrata.exe`,
      `${win.name}/install.ps1`,
    ].sort(),
  );

  // bin/rastrata.exe is a Windows PE executable starting with "MZ".
  const exe = entries.get(`${win.name}/bin/rastrata.exe`)?.data;
  expect(exe).toBeDefined();
  expect(exe?.[0]).toBe(0x4d);
  expect(exe?.[1]).toBe(0x5a);

  expect(entries.get(`${win.name}/PLATFORM`)?.data.toString("utf8")).toBe("windows-amd64\n");
  expect(entries.get(`${win.name}/VERSION`)?.data.toString("utf8")).toBe(`${version}\n`);

  const readme = entries.get(`${win.name}/README.txt`)?.data.toString("utf8") ?? "";
  expect(readme).toContain(".\\install.ps1");
  expect(readme).toContain("rastrata login");
  expect(readme).not.toContain("\u2014");

  const installer = entries.get(`${win.name}/install.ps1`)?.data.toString("utf8") ?? "";
  expect(installer).toContain("SHA256SUMS");
  expect(installer).toContain("rastrata.exe");
  expect(installer).toContain("rastrata login");

  // Every entry in SHA256SUMS matches its actual bytes in the archive, and every file except SHA256SUMS is listed.
  const sumLines = (entries.get(`${win.name}/SHA256SUMS`)?.data.toString("utf8") ?? "")
    .trim()
    .split("\n");
  const listedFiles: string[] = [];
  for (const line of sumLines) {
    const match = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    expect(match, line).not.toBeNull();
    const expectedHex = match?.[1] ?? "";
    const rel = match?.[2] ?? "";
    listedFiles.push(rel);
    const entry = entries.get(`${win.name}/${rel}`);
    expect(entry, rel).toBeDefined();
    expect(
      createHash("sha256")
        .update(entry?.data ?? Buffer.alloc(0))
        .digest("hex"),
    ).toBe(expectedHex);
  }
  expect(listedFiles.sort()).toEqual([
    "PLATFORM",
    "README.txt",
    "VERSION",
    "bin/rastrata.exe",
    "install.ps1",
  ]);

  // windows-arm64 also builds cleanly with a PE header.
  const arm64 = await buildCliPackage({
    outDirectory: join(workspace, "dist-win-arm64"),
    platform: parsePlatform("windows-arm64"),
  });
  expect(basename(arm64.archive)).toBe(`rastrata-cli-${version}-windows-arm64.zip`);
  const arm64Entries = readZip(readFileSync(arm64.archive));
  const arm64Exe = arm64Entries.get(`${arm64.name}/bin/rastrata.exe`)?.data;
  expect(arm64Exe?.[0]).toBe(0x4d);
  expect(arm64Exe?.[1]).toBe(0x5a);
  expect(arm64Entries.get(`${arm64.name}/PLATFORM`)?.data.toString("utf8")).toBe("windows-arm64\n");
}, 300_000);
