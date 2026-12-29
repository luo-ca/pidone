import { accessSync, constants, lstatSync, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, realpath, rm, readFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { resizeImage } from "@earendil-works/pi-coding-agent";
import type { ImageContent } from "@earendil-works/pi-ai";
import {
  attachmentKind,
  attachmentLimits,
  imageMimeTypes,
  type Attachment,
  type AttachmentInput,
} from "../shared/contracts.js";
import { AppError, newId } from "./store.js";
import { attachmentPromptSeparator } from "../shared/chat.js";

export interface PreparedAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  bytes: Buffer;
}

function invalidAttachment(name: string, reason: string): never {
  throw new AppError(400, "INVALID_ATTACHMENT", `${name}：${reason}`);
}

export function checkAttachmentCount(count: number) {
  if (count > attachmentLimits.count)
    throw new AppError(400, "ATTACHMENT_LIMIT", "每条消息最多添加 5 个附件");
}

/** Shared real-byte rules, after decoding an upload or before reading an outbound file. */
export function attachmentByteValidator(name: string, declaredMimeType: string, previousBytes: number) {
  const fail = (reason: string) => invalidAttachment(name, reason);
  const kind = attachmentKind(name, declaredMimeType);
  const checkKind = () => {
    if (!kind) fail("仅支持 PNG、JPEG、WebP 图片及 UTF-8 文本和代码文件");
  };
  const checkSize = (size: number) => {
    checkKind();
    if (size > (kind === "image" ? attachmentLimits.imageBytes : attachmentLimits.textBytes))
      fail(kind === "image" ? "图片不能超过 5 MiB" : "文本文件不能超过 1 MiB");
    if (size + previousBytes > attachmentLimits.totalBytes) fail("附件总大小不能超过 10 MiB");
  };
  return {
    checkKind,
    checkSize,
    async prepare(bytes: Buffer): Promise<PreparedAttachment> {
      checkSize(bytes.length);
      let mimeType = "text/plain; charset=utf-8";
      if (kind === "image") {
        mimeType = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          ? "image/png"
          : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
            ? "image/jpeg"
            : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
              ? "image/webp"
              : "";
        if (!mimeType || (imageMimeTypes.includes(declaredMimeType) && declaredMimeType !== mimeType))
          fail("图片实际格式与声明不符");
        if (!(await resizeImage(bytes, mimeType))) fail("图片内容无法读取");
      } else {
        try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
        catch { fail("需要有效的 UTF-8 文本"); }
        if (bytes.includes(0)) fail("不支持二进制文件");
      }
      return { id: newId("A"), name: name.split(/[\\/]/).at(-1)!, mimeType, size: bytes.length, bytes };
    },
  };
}

export async function prepareAttachments(inputs: AttachmentInput[]): Promise<PreparedAttachment[]> {
  checkAttachmentCount(inputs.length);
  let total = 0;
  const prepared: PreparedAttachment[] = [];
  for (const input of inputs) {
    if (input.data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data))
      invalidAttachment(input.name, "文件编码无效");
    const validator = attachmentByteValidator(input.name, input.mimeType, total);
    validator.checkKind();
    const bytes = Buffer.from(input.data, "base64");
    if (bytes.toString("base64") !== input.data) invalidAttachment(input.name, "文件编码无效");
    prepared.push(await validator.prepare(bytes));
    total += bytes.length;
  }
  return prepared;
}
export function attachmentPath(dataDir: string, id: string) {
  if (!/^A-[a-f0-9]+$/.test(id))
    throw new AppError(404, "ATTACHMENT_NOT_FOUND", "找不到该附件");
  return join(dataDir, "attachments", id);
}
// Keep the final availability check in the same synchronous turn as the Task write.
export function requireReadableAttachments(dataDir: string, files: Attachment[]) {
  for (const file of files) {
    const path = attachmentPath(dataDir, file.id);
    try {
      if (lstatSync(path).isFile()) {
        accessSync(path, constants.R_OK);
        continue;
      }
    } catch {
      // A moved or unreadable file is reported by its name on the goal card.
    }
    throw new AppError(404, "ATTACHMENT_UNAVAILABLE", file.name);
  }
}

const storageUnavailable = () => new AppError(500, "ATTACHMENT_STORAGE_UNAVAILABLE", "无法安全保存或清理附件副本");
const sameEntry = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;
const noLinks = (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

async function storageDirectory(path: string) {
  const info = await lstat(path, { bigint: true });
  if (!info.isDirectory() || relative(path, await realpath(path)) !== "") throw storageUnavailable();
  return info;
}

async function ensureStorageDirectory(path: string): Promise<BigIntStats> {
  try { return await storageDirectory(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await ensureStorageDirectory(dirname(path));
  await mkdir(path, { mode: 0o700 }).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  });
  return storageDirectory(path);
}

async function withAttachmentStorage(
  dataDir: string, create: boolean,
  use: (anchor: string, directory: string, recheck: () => Promise<void>) => Promise<void>,
) {
  const root = resolve(dataDir), directory = join(root, "attachments");
  const inspect = create ? ensureStorageDirectory : storageDirectory;
  const rootInfo = await inspect(root);
  const directoryInfo = await inspect(directory);
  // Anchor I/O on Linux when procfs is available. Elsewhere recheck identity
  // around the exclusive open before giving the descriptor any attachment bytes.
  const folder = process.platform === "linux" && await realpath("/proc/self/fd").catch(() => null)
    ? await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | noLinks)
    : undefined;
  try {
    const anchor = folder ? `/proc/self/fd/${folder.fd}` : directory;
    const recheck = async () => {
      if (!sameEntry(rootInfo, await storageDirectory(root)) || !sameEntry(directoryInfo, await storageDirectory(directory)) ||
        (folder && (!sameEntry(directoryInfo, await folder.stat({ bigint: true })) || relative(directory, await realpath(anchor)) !== "")))
        throw storageUnavailable();
    };
    await use(anchor, directory, recheck);
  } finally { await folder?.close(); }
}

export async function saveAttachmentFiles(dataDir: string, files: PreparedAttachment[]) {
  if (!files.length) return;
  try {
    await withAttachmentStorage(dataDir, true, async (anchor, directory, recheck) => {
      const written: { path: string; info: BigIntStats }[] = [];
      try {
        for (const file of files) {
          const path = attachmentPath(dataDir, file.id), anchored = join(anchor, file.id);
          await recheck();
          const handle = await open(anchored, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noLinks, 0o600);
          try {
            const info = await handle.stat({ bigint: true });
            const checkLeaf = async () => {
              await recheck();
              const leaf = await lstat(path, { bigint: true });
              if (!leaf.isFile() || leaf.nlink !== 1n || !sameEntry(info, leaf)) throw storageUnavailable();
            };
            written.push({ path: anchored, info });
            await checkLeaf();
            await handle.writeFile(file.bytes);
            await checkLeaf();
          } finally { await handle.close(); }
        }
      } catch (error) {
        for (const { path, info } of written) {
          if (anchor === directory) await recheck();
          const current = await lstat(path, { bigint: true }).catch(() => undefined);
          if (current && sameEntry(current, info)) await rm(path, { force: true });
        }
        throw error;
      }
    });
  } catch { throw storageUnavailable(); }
}

export async function removeAttachmentFiles(dataDir: string, files: Pick<Attachment, "id">[]) {
  if (!files.length) return;
  try {
    await withAttachmentStorage(dataDir, false, async (anchor, _, recheck) => {
      for (const file of files) {
        const name = basename(attachmentPath(dataDir, file.id));
        await recheck();
        await rm(join(anchor, name), { force: true });
      }
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw storageUnavailable();
  }
}
export function materialReferences(dataDir: string, files: Attachment[]) {
  return files.map((file) => ({
    ...file,
    path: attachmentPath(dataDir, file.id),
  }));
}
export function materialPrompt(
  dataDir: string,
  content: string,
  files: Attachment[],
) {
  return files.length
    ? `${content || "请查看所附材料。"}${attachmentPromptSeparator}${JSON.stringify(materialReferences(dataDir, files))}`
    : content;
}
export async function attachmentPrompt(
  dataDir: string,
  content: string,
  files: Attachment[],
) {
  const images: ImageContent[] = [];
  for (const file of files)
    if (imageMimeTypes.includes(file.mimeType))
      images.push({
        type: "image",
        mimeType: file.mimeType,
        data: await readFile(attachmentPath(dataDir, file.id), "base64").catch(() => {
          throw new AppError(404, "ATTACHMENT_UNAVAILABLE", file.name);
        }),
      });
  return { text: materialPrompt(dataDir, content, files), images };
}
