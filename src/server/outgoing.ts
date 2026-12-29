import { z } from "zod";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { attachmentLimits } from "../shared/chat.js";
import type { Message, OutgoingMaterial, ReplySegment } from "../shared/contracts.js";
import { deliveryEvidenceParamsSchema, deliveryRevisionSchema } from "../shared/delivery.js";
import { removeAttachmentFiles, saveAttachmentFiles } from "./attachments.js";
import type { ServerConfig } from "./config.js";
import type { DeliveryEvidenceFiles } from "./delivery-evidence.js";
import { outgoingDirectory, prepareOutgoingFiles } from "./outgoing-files.js";
import { assertOutgoingReview, prepareOutgoingReview, type OutgoingReview } from "./outgoing-review.js";
import { AppError, type Store } from "./store.js";

const sendMessageInput = z.strictObject({
  type: z.enum(["normal", "attention"]).default("normal"),
  content: z.string().trim().min(1).max(50_000),
  attachments: z.array(z.discriminatedUnion("source", [
    z.strictObject({ source: z.literal("generated"), name: z.string().min(1).max(255) }),
    z.strictObject({ source: z.literal("project"), path: z.string().min(1).max(4096) }),
    z.strictObject({ source: z.literal("review"), taskId: deliveryEvidenceParamsSchema.shape.id,
      revision: deliveryRevisionSchema, evidenceId: deliveryEvidenceParamsSchema.shape.evidenceId }),
  ])).max(attachmentLimits.count).optional(),
});

type SendArgs = z.output<typeof sendMessageInput>;
type MessageReceipt = { messageId: string; sessionId: string; type: Message["type"] };
export function mainSendMessageTool(dataDir: string, sessionId: string, action: (args: SendArgs, signal?: AbortSignal) => Promise<MessageReceipt>): ToolDefinition {
  const description = sendMessageDescription(dataDir, sessionId);
  return { name: "send_message", label: "send_message", description, promptSnippet: description,
    parameters: Type.Unsafe(z.toJSONSchema(sendMessageInput)), executionMode: "sequential",
    // Reject before Pi can coerce arguments or echo malformed raw input.
    prepareArguments: parseSendMessage,
    async execute(_id: string, input: unknown, signal?: AbortSignal) {
      signal?.throwIfAborted();
      const args = parseSendMessage(input);
      const receipt = await action(args, signal);
      const outgoing = !!args.attachments?.length;
      return { content: [{ type: "text" as const, text: JSON.stringify(receipt) }],
        details: outgoing ? { outgoingMessageId: receipt.messageId } : {},
        ...(outgoing && { terminate: true }) };
    },
  };
}

function parseSendMessage(input: unknown): SendArgs {
  const parsed = sendMessageInput.safeParse(input);
  if (!parsed.success) throw new AppError(400, "INVALID_SEND_MESSAGE", "需要非空正文；每条最多 5 项，请核对消息类型和材料定位格式");
  if (parsed.data.attachments?.length && parsed.data.type !== "normal")
    throw new AppError(400, "INVALID_OUTGOING_TYPE", "仅普通消息可以附带材料");
  return parsed.data;
}

// This description is for the Main tool/model only. Never put it in a reply or activity event.
function sendMessageDescription(dataDir: string, sessionId: string) {
  return "向当前 Main 会话发送一条有正文的公开消息。发文件时用 normal 并在 attachments 中按顺序传最多 5 项。" +
    `generated：仅本会话中新生成的文件，使用原生 write 写到私有目录 ${outgoingDirectory(dataDir, sessionId)}，传 name（文件名），不要公开该目录。` +
    "project：传项目文件列表可见的相对 path。review：从 get_task 的 shareableReview 获取 taskId、revision、evidenceId，指定历史版时先传 reviewRevision。" +
    "未发送任何材料时可选择 attention 提醒。发件成功后不重复发送正文。";
}

export async function sendMainMessage(store: Store, config: ServerConfig, files: DeliveryEvidenceFiles,
  sessionId: string, args: SendArgs, assertRunning: () => void, prepareSegment: () => ReplySegment | undefined) {
  const requireMain = () => {
    assertRunning();
    if (store.session(sessionId).target !== "main") throw new AppError(403, "MAIN_REQUIRED", "仅 Main 会话可以发送此消息");
  };
  requireMain();
  const items = args.attachments ?? [];
  const info = ({ id, sessionId, type }: Message): MessageReceipt => ({ messageId: id, sessionId, type });
  if (!items.length) return info(store.message(sessionId, "assistant", args.content, { type: args.type }, { role: "main" }));

  const ordinary = items.filter(item => item.source !== "review");
  // Verify all selected review references as well as every ordinary byte before
  // creating copies. Review bytes are checked one at a time and never persisted here.
  const reviews: OutgoingReview[] = [];
  for (const item of items) {
    if (item.source === "review") reviews.push(await prepareOutgoingReview(store, files, sessionId, item));
    assertRunning();
  }
  const worktrees = ordinary.some(item => item.source === "project")
    ? [...store.listTasks(), ...store.listTrash()].flatMap(task => task.worktree ? [task.worktree] : []) : [];
  const prepared = ordinary.length ? await prepareOutgoingFiles(config, sessionId, worktrees, ordinary).catch(error => {
    if (error instanceof AppError) throw error; // The ordinary reader publishes only safe, fixed-context errors.
    throw new AppError(400, "OUTGOING_FILE_UNAVAILABLE", "无法安全读取发件文件");
  }) : [];
  let reviewIndex = 0, fileIndex = 0;
  const outgoing: OutgoingMaterial[] = items.map(item => item.source === "review"
    ? reviews[reviewIndex++]! : { source: item.source, attachmentId: prepared[fileIndex++]!.id });
  requireMain();
  try { await saveAttachmentFiles(config.dataDir, prepared); }
  catch { throw new AppError(500, "OUTGOING_SAVE_FAILED", "未发送消息：无法保存附件副本"); }
  try {
    requireMain();
    for (const item of reviews) assertOutgoingReview(store, sessionId, item);
    const segment = prepareSegment();
    return info(store.message(sessionId, "assistant", args.content, {
      attachments: prepared, outgoing, ...(segment && { id: segment.id, anchorUserMessageId: segment.anchorUserMessageId }),
    }, { role: "main" }));
  } catch (error) {
    await removeAttachmentFiles(config.dataDir, prepared).catch(() => {});
    if (error instanceof AppError) throw error;
    assertRunning();
    throw new AppError(500, "OUTGOING_SAVE_FAILED", "未发送消息：无法保存消息及材料");
  }
}
