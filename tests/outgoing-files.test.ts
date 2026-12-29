import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { link, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readScopedRegularFile } from "../src/server/project-files.js";
import { AppError } from "../src/server/store.js";
import { attachmentLimits } from "../src/shared/chat.js";
import { attachmentPath, saveAttachmentFiles } from "../src/server/attachments.js";
import { outgoingDirectory, prepareOutgoingFiles } from "../src/server/outgoing-files.js";
import { exec, tempDir, testConfig } from "./helpers.js";

const sessionId = "S-a9";
const generated = (name: string) => ({ source: "generated", name } as const);
const projectFile = (path: string) => ({ source: "project", path } as const);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AJ//Z", "base64");
const webp = Buffer.from("UklGRiQAAABXRUJQVlA4IBgAAABQAQCdASoBAAEAAgA0JaQABHQAAP5oAAA=", "base64");

async function fixture() {
  const root = await tempDir();
  const config = testConfig(root, join(root, "private-data"), 4310);
  const directory = outgoingDirectory(config.dataDir, sessionId);
  await mkdir(directory, { recursive: true });
  await exec("git", ["init", root]);
  return { config, directory, root };
}

it("prepares ordered snapshots of original PNG, JPEG, WebP, and UTF-8 bytes", async () => {
  const { config, directory, root } = await fixture();
  const report = Buffer.from("\ufeff报告\nconst value = 1;\n");
  const inputs = [
    [generated("报告.md"), join(directory, "报告.md"), report, "text/plain; charset=utf-8"],
    [projectFile("shot.png"), join(root, "shot.png"), png, "image/png"],
    [generated("shot.jpg"), join(directory, "shot.jpg"), jpeg, "image/jpeg"],
    [projectFile("shot.webp"), join(root, "shot.webp"), webp, "image/webp"],
  ] as const;
  expect(directory).toBe(join(config.dataDir, "sessions", sessionId, "outgoing"));
  for (const [, path, bytes] of inputs) await writeFile(path, bytes);
  const files = await prepareOutgoingFiles(config, sessionId, [], inputs.map(([item]) => item));
  expect(files.map(({ name, mimeType, size, bytes }) => ({ name, mimeType, size, bytes }))).toEqual(
    inputs.map(([item, , bytes, mimeType]) => ({ name: "name" in item ? item.name : item.path, mimeType, size: bytes.length, bytes })),
  );
  await saveAttachmentFiles(config.dataDir, files);
  await writeFile(inputs[0][1], "changed");
  await rename(inputs[1][1], join(root, "renamed.png"));
  await rm(inputs[2][1]);
  for (let i = 0; i < inputs.length; i++) expect(await readFile(attachmentPath(config.dataDir, files[i]!.id))).toEqual(inputs[i]![2]);
});

it("accepts exact byte boundaries and rejects unsupported, invalid or oversized sets", async () => {
  const { config, directory, root } = await fixture();
  const { imageBytes, textBytes, totalBytes } = attachmentLimits;
  await writeFile(join(root, "max.png"), Buffer.concat([png, Buffer.alloc(imageBytes - png.length)]));
  await writeFile(join(directory, "max.png"), Buffer.concat([png, Buffer.alloc(imageBytes - png.length)]));
  await writeFile(join(directory, "text.md"), Buffer.alloc(textBytes, 0x61));
  const files = await prepareOutgoingFiles(config, sessionId, [], [projectFile("max.png"), generated("max.png")]);
  expect(files.map(file => file.size)).toEqual([imageBytes, imageBytes]);
  expect(files.reduce((size, file) => size + file.size, 0)).toBe(totalBytes);
  const text = await prepareOutgoingFiles(config, sessionId, [], [generated("text.md")]);
  expect(text[0]?.size).toBe(textBytes);
  await expect(prepareOutgoingFiles(config, sessionId, [], [projectFile("max.png"), generated("max.png"), generated("text.md")])).rejects.toThrow("10 MiB");
  await expect(prepareOutgoingFiles(config, sessionId, [], Array.from({ length: 6 }, () => generated("text.md")))).rejects.toMatchObject({ code: "ATTACHMENT_LIMIT" });
  for (const [name, bytes, reason] of [
    ["large.png", Buffer.alloc(imageBytes + 1), "5 MiB"],
    ["large.ts", Buffer.alloc(textBytes + 1), "1 MiB"],
    ["fake.png", webp, "实际格式"],
    ["broken.png", png.subarray(0, 8), "图片内容无法读取"],
    ["invalid.md", Buffer.from([0xff]), "UTF-8"],
    ["binary.ts", Buffer.from("code\0text"), "二进制"],
    ["not-a-report.pdf", Buffer.from("plain text"), "仅支持"],
    ["not-a-recording.mp4", Buffer.from("plain text"), "仅支持"],
  ] as const) {
    await writeFile(join(directory, name), bytes);
    await expect(prepareOutgoingFiles(config, sessionId, [], [generated(name)])).rejects.toThrow(reason);
  }
});

it("shares only project-list-visible files, including force-tracked files in ignored directories", async () => {
  const { config, root } = await fixture();
  const worktree = join(root, "worktree");
  config.globalModelSettingsFile = join(root, "models.txt");
  await writeFile(join(root, ".gitignore"), "ignored/\nsecret.txt\n");
  await mkdir(join(root, "ignored"));
  await mkdir(worktree);
  for (const path of ["ignored/tracked.txt", "ignored/hidden.txt", "secret.txt", "private-data/report.txt", "worktree/file.txt", "models.txt", "models.txt-wal"])
    await writeFile(join(root, path), "data");
  await exec("git", ["add", "-f", "ignored/tracked.txt"], { cwd: root });
  expect(await prepareOutgoingFiles(config, sessionId, [worktree], [projectFile("ignored/tracked.txt")])).toMatchObject([{ name: "tracked.txt", size: 4 }]);
  for (const path of ["ignored/hidden.txt", "secret.txt", "private-data/report.txt", "worktree/file.txt", "models.txt", "models.txt-wal"])
    await expect(prepareOutgoingFiles(config, sessionId, [worktree], [projectFile(path)])).rejects.toMatchObject({ code: "PROJECT_FILE_NOT_FOUND", message: "项目文件不可用" });
  await expect(prepareOutgoingFiles(config, sessionId, [worktree], [projectFile(".git/config")])).rejects.toMatchObject({ code: "PROJECT_FILE_INVALID_PATH" });
});

it("rejects escaped, linked, non-file, and other-session sources without showing local paths", async () => {
  const { config, directory, root } = await fixture();
  const outside = await tempDir();
  const secret = join(outside, "secret.txt");
  const other = outgoingDirectory(config.dataDir, "S-ff");
  await mkdir(other, { recursive: true });
  await writeFile(join(other, "private.txt"), "other session");
  await writeFile(secret, "private bytes");
  await symlink(secret, join(directory, "source.txt"));
  await link(secret, join(root, "hardlink.txt"));
  await symlink(outside, join(root, "outside"), "dir");
  await mkdir(join(directory, "folder.txt"));
  const invalid = [
    generated(secret), generated("../secret.txt"), generated("sub/secret.txt"), generated("C:secret.txt"),
    generated("line\nfeed.txt"), generated("nested\\secret.txt"), generated("source.txt"), generated("folder.txt"), generated("private.txt"),
    projectFile(secret), projectFile("other/../secret.txt"), projectFile("C:/secret.txt"), projectFile("outside/secret.txt"), projectFile("hardlink.txt"),
    projectFile("private-data/sessions/S-ff/outgoing/private.txt"),
  ];
  if (process.platform !== "win32") {
    execFileSync("mkfifo", [join(directory, "pipe.txt")]);
    invalid.push(generated("pipe.txt"));
  }
  for (const item of invalid) {
    await expect(prepareOutgoingFiles(config, sessionId, [], [item])).rejects.toMatchObject({
      status: expect.any(Number), message: expect.not.stringMatching(/[/\\]/),
    });
  }
  expect(() => outgoingDirectory(config.dataDir, "../S-ff")).toThrow();
  await rename(directory, directory + "-old");
  await symlink(outside, directory, "dir");
  await expect(prepareOutgoingFiles(config, sessionId, [], [generated("secret.txt")])).rejects.toMatchObject({ code: "OUTGOING_FILE_UNAVAILABLE" });
  await rename(join(config.dataDir, "sessions", sessionId), join(config.dataDir, "sessions", "S-older"));
  await symlink(join(config.dataDir, "sessions", "S-ff"), join(config.dataDir, "sessions", sessionId), "dir");
  await expect(prepareOutgoingFiles(config, sessionId, [], [generated("private.txt")])).rejects.toMatchObject({ code: "OUTGOING_FILE_UNAVAILABLE" });
});

it("refuses a file or ancestor replaced after initial scope checks", async () => {
  const root = await tempDir(), outside = await tempDir(), inner = join(root, "inner");
  await mkdir(inner);
  await writeFile(join(inner, "report.txt"), "public");
  await writeFile(join(outside, "report.txt"), "private");
  const unavailable = () => new AppError(404, "UNAVAILABLE", "File unavailable");
  const file = join(inner, "report.txt");
  await expect(readScopedRegularFile(root, ["inner", "report.txt"], unavailable, () => {}, async () => {
    await rename(file, file + "-old");
    await writeFile(file, "replacement");
  })).rejects.toMatchObject({ code: "UNAVAILABLE" });
  await expect(readScopedRegularFile(root, ["inner", "report.txt"], unavailable, () => {}, async () => {
    await rename(inner, inner + "-old");
    await symlink(outside, inner, "dir");
  })).rejects.toMatchObject({ code: "UNAVAILABLE" });
});
