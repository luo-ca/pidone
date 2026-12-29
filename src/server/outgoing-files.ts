import { join, resolve, win32 } from "node:path";
import { attachmentByteValidator, checkAttachmentCount, type PreparedAttachment } from "./attachments.js";
import type { ServerConfig } from "./config.js";
import { projectPathSegments, readScopedRegularFile, readVisibleProjectFile } from "./project-files.js";
import { AppError } from "./store.js";

type OrdinaryReference = { source: "generated"; name: string } | { source: "project"; path: string };

const invalidPath = () => new AppError(400, "INVALID_OUTGOING_FILE_PATH", "请指定本会话生成区的文件名或项目内的相对路径");
const unavailable = () => new AppError(404, "OUTGOING_FILE_UNAVAILABLE", "本会话的生成文件缺失、已变更或不可安全读取");

function requireSessionId(sessionId: string) {
  if (!/^S-[a-f0-9]+$/.test(sessionId)) throw invalidPath();
}

export function outgoingDirectory(dataDir: string, sessionId: string): string {
  requireSessionId(sessionId);
  return join(dataDir, "sessions", sessionId, "outgoing");
}

export async function prepareOutgoingFiles(
  config: ServerConfig, sessionId: string, worktrees: string[], items: OrdinaryReference[],
): Promise<PreparedAttachment[]> {
  requireSessionId(sessionId);
  checkAttachmentCount(items.length);
  const prepared: PreparedAttachment[] = [];
  let total = 0;
  for (const item of items) {
    const path = item.source === "generated" ? item.name : item.path;
    if (win32.isAbsolute(path) || /^[a-z]:/i.test(path)) throw invalidPath();
    const segments = projectPathSegments(path);
    const name = segments.at(-1);
    if (!name || name.length > 255 || /[\x00-\x1f\x7f]/.test(name) ||
      (item.source === "generated" && (segments.length !== 1 || /[:<>"|?*]|[. ]$/.test(name) || /^\.(?:git|pidone)$/i.test(name))))
      throw invalidPath();
    const mimeType = /\.png$/i.test(name) ? "image/png" : /\.jpe?g$/i.test(name) ? "image/jpeg" : /\.webp$/i.test(name) ? "image/webp" : "";
    const validator = attachmentByteValidator(name, mimeType, total);
    let file: PreparedAttachment;
    try {
      const bytes = item.source === "generated"
        ? await readScopedRegularFile(resolve(config.dataDir), ["sessions", sessionId, "outgoing", name], unavailable, validator.checkSize)
        : await readVisibleProjectFile(config, path, worktrees, validator.checkSize);
      file = await validator.prepare(bytes);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw unavailable();
    }
    total += file.size;
    prepared.push(file);
  }
  return prepared;
}
