import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { serviceConfig, serviceModelSettingsFile } from "../../src/server/config.js";
import type { ModelConfiguration, StoredModel } from "../../src/server/model-settings.js";
import { defaultContext, modelConnectionSchema, modelProtocolSchema } from "../../src/shared/model-settings.js";
import { z } from "zod";

const storedModel = modelConnectionSchema.extend({ id: z.string(), apiKey: z.string().min(1) });
const publicModel = z.object({
  id: z.string(), modelId: z.string(), protocol: modelProtocolSchema,
});

export function modelCatalog(path = serviceModelSettingsFile(serviceConfig(0))) {
  if (!existsSync(path)) return [];
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get();
    if (!table) return [];
    const row = db.prepare("SELECT json_extract(m.value, '$.id') AS id, json_extract(m.value, '$.modelId') AS modelId, json_extract(m.value, '$.protocol') AS protocol FROM settings s, json_each(s.value, '$.models') m WHERE s.id = 1").all();
    return publicModel.array().parse(row);
  } finally { db.close(); }
}

export function selectModel(selector: string, path = serviceModelSettingsFile(serviceConfig(0))) {
  const models = modelCatalog(path);
  const exact = models.find(model => model.id === selector);
  const matches = exact ? [exact] : models.filter(model => model.modelId === selector);
  const match = matches[0];
  if (matches.length > 1) throw new Error("模型 ID 对应多个连接。请从 benchmark models 选择连接标识。");
  if (!match) throw new Error("本机模型库中没有找到所选连接。请运行 benchmark models。");
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT m.value AS value FROM settings s, json_each(s.value, '$.models') m WHERE s.id = 1 AND json_extract(m.value, '$.id') = ?").get(match.id) as { value: string } | undefined;
    const record = storedModel.safeParse(row && JSON.parse(row.value));
    if (!record.success) throw new Error("所选连接不能读取，请在 PiDone 核对配置。");
    return record.data;
  } finally { db.close(); }
}

export function selectRoles(leadSelector: string, workerSelector?: string, path?: string) {
  const resolve = (role: string, selector: string) => {
    try { return selectModel(selector, path); }
    catch (error) { throw new Error(role + " · " + (error instanceof Error ? error.message : "模型连接不可用")); }
  };
  const lead = resolve("TaskLead", leadSelector);
  const worker = workerSelector === undefined ? lead : resolve("Worker", workerSelector);
  return { lead, worker };
}

export async function configureModel(path: string, model: StoredModel, worker: StoredModel = model) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, "", { mode: 0o600, flag: "wx" });
  const db = new Database(path);
  try {
    const configuration: Omit<ModelConfiguration, "revision"> = {
      context: defaultContext,
      defaultModelId: model.id,
      models: worker.id === model.id ? [model] : [model, worker],
      roles: { main: model.id, taskLead: model.id, worker: worker.id },
    };
    db.exec("CREATE TABLE settings (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, value TEXT NOT NULL)");
    db.prepare("INSERT INTO settings VALUES (1,0,?)").run(JSON.stringify(configuration));
  } finally { db.close(); }
}
