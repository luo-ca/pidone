import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  confirmInput,
  deliveryDecisionInputSchema,
  deliveryEvidenceParamsSchema,
  deliveryPolicySchema,
  deliveryRequestInputSchema,
  deliverySchema,
  deliveryVerificationSchema,
  deliveryVersionParamsSchema,
  goalChangeInput,
  goalSchema,
  submitDeliveryInputSchema,
  taskStatusSchema,
  type Message,
  type MessageCenterItem,
} from "../src/shared/contracts.js";

const goal = { title: "Report", goal: "Export CSV", criteria: ["Export matches expected data"] };
const copy = { title: "Verified output", description: "Shows the expected rows and totals" };
const command = { kind: "command", checkRef: "check-2678", ...copy };
const submission = {
  summary: "Exports CSV",
  usage: "Run the export command",
  limitations: [],
  unverified: ["Large inputs"],
  evidence: [command],
};

describe("delivery creation contracts", () => {
  it("defaults to required evidence, automatic approval and Web verification without defaulting over bad data", () => {
    expect(deliveryPolicySchema.parse(undefined)).toEqual({ evidenceRequired: true, approval: "auto" });
    expect(deliveryPolicySchema.parse({ evidenceRequired: true, approval: "human" }).approval).toBe("human");
    for (const policy of [null, {}, { evidenceRequired: false, approval: "auto" }, { evidenceRequired: true, approval: "bypass" }]) {
      expect(deliveryPolicySchema.safeParse(policy).success).toBe(false);
    }
    expect(goalSchema.parse(goal).verification).toBe("web");
    expect(z.toJSONSchema(goalSchema).required).not.toContain("verification");
    expect(goalChangeInput.parse({ ...goal, baseRevision: 1, verification: "non_application" }).verification).toBe("non_application");
    expect(deliveryVerificationSchema.safeParse(null).success).toBe(false);
    expect(taskStatusSchema.parse("pending_review")).toBe("pending_review");
  });

  it("allows selection only in the confirmation shape, deferring new-proposal identity to Runtime", () => {
    expect(confirmInput.parse({ proposalId: "P-123" })).toEqual({ proposalId: "P-123", action: "confirm" });
    expect(confirmInput.parse({ proposalId: "P-123", approval: "human" }).approval).toBe("human");
    for (const patch of [{ approval: "unknown" }, { evidenceRequired: false }, { approved: true }, { verification: "non_application" }, { action: "reject", approval: "human" }]) {
      expect(confirmInput.safeParse({ proposalId: "P-123", ...patch }).success).toBe(false);
    }
    expect(goalSchema.safeParse({ ...goal, approval: "human" }).success).toBe(false);
    expect(goalChangeInput.safeParse({ ...goal, baseRevision: 1, deliveryPolicy: { approval: "auto" } }).success).toBe(false);
  });
});

describe("evidence references", () => {
  it("accepts registered source identifiers and named comparison references", () => {
    const evidence = [command,
      { kind: "test", checkRef: "check-a", ...copy },
      { kind: "run", checkRef: "browser-a", instanceId: "preview-a", ...copy },
      { kind: "screenshot", checkRef: "browser-a", ...copy },
      { kind: "document", materialRef: "material-b", ...copy },
      { kind: "comparison", ...copy,
        before: { kind: "file", materialRef: "baseline-a", title: "Before" },
        after: { kind: "screenshot", checkRef: "browser-a", title: "After" },
      },
    ];
    expect(submitDeliveryInputSchema.parse({ ...submission, evidence }).evidence).toEqual(evidence);
    // Agent tools expose this same schema as JSON Schema through the SDK.
    expect(z.toJSONSchema(submitDeliveryInputSchema)).toMatchObject({ additionalProperties: false });
  });

  it("rejects empty, self-reported or caller-qualified evidence", () => {
    for (const evidence of [[], ["Tests passed"], [copy], [{ ...command, exitCode: 0 }],
      [{ ...command, checkRef: "https://example.org" }],
      [{ ...command, phase: "integrated", deliveryRevision: 3 }],
      [{ ...copy, kind: "run", url: "https://example.org" }],
      [{ ...copy, kind: "file", materialRef: "../../some-file" }],
      [{ ...copy, kind: "file", materialRef: "id", path: "/tmp/file" }],
      [{ ...copy, kind: "comparison", before: copy, after: copy }],
    ]) {
      expect(submitDeliveryInputSchema.safeParse({ ...submission, evidence }).success).toBe(false);
    }
    expect(submitDeliveryInputSchema.safeParse({ ...submission, verification: "non_application" }).success).toBe(false);
    expect(submitDeliveryInputSchema.safeParse({ ...submission, usage: " " }).success).toBe(false);
  });
});

describe("version-specific requests", () => {
  it("accepts only a canonical positive revision and opaque identifiers", () => {
    expect(deliveryVersionParamsSchema.parse({ id: "T-a", revision: "12" })).toEqual({ id: "T-a", revision: 12 });
    for (const revision of ["0", "01", "-2", "1.1", "1e3", "9007199254740992"]) {
      expect(deliveryVersionParamsSchema.safeParse({ id: "T-a", revision }).success).toBe(false);
    }
    expect(deliveryEvidenceParamsSchema.safeParse({ id: "T-a", revision: "1", evidenceId: "../artifact" }).success).toBe(false);
  });

  it("separates decisions from ordinary requests and requires feedback to request changes", () => {
    const token = "abc.def-ghi_jkl";
    expect(deliveryDecisionInputSchema.parse({ decision: "approve", decisionToken: token }).decision).toBe("approve");
    expect(deliveryDecisionInputSchema.parse({ decision: "request_changes", decisionToken: token, feedback: " Fix totals " })).toMatchObject({ feedback: "Fix totals" });
    for (const body of [{ decision: "approve" }, { decision: "approve", decisionToken: token, revision: 2 },
      { decision: "request_changes", decisionToken: token, feedback: " " }]) {
      expect(deliveryDecisionInputSchema.safeParse(body).success).toBe(false);
    }
    expect(deliveryRequestInputSchema.parse({ kind: "run" })).toEqual({ kind: "run" });
    expect(deliveryRequestInputSchema.parse({ kind: "message", content: "Can I run it?" }).kind).toBe("message");
    expect(deliveryRequestInputSchema.safeParse({ kind: "run", decision: "approve", decisionToken: token }).success).toBe(false);
  });
});

describe("public results", () => {
  it("keeps legacy messages and URL results readable without synthesizing an approval or revision", () => {
    const message: Message = {
      id: "msg-ab", sessionId: "S-a", taskId: "T-a", role: "assistant", type: "completion", content: "Delivered",
      attachments: [], proposal: null, question: null, replyToQuestionId: null, createdAt: "2026-01-01T00:00:00Z",
      delivery: { summary: "Legacy app", url: "http://localhost:3000", previewStatus: "stopped", commitSha: "a", mergeSha: "b", checks: [], deliveredAt: "2026-01-01T00:00:00Z" },
    };
    const centerItem: MessageCenterItem = { id: message.id, sessionId: message.sessionId, createdAt: message.createdAt, kind: "completion", sessionName: "Main", summary: message.content, pending: false };
    expect(deliverySchema.parse(message.delivery)).toEqual(message.delivery);
    expect(centerItem.reviewAttention).toBeUndefined();
    expect(message.reviewAttention).toBeUndefined();
  });

  it("distinguishes new Web and material-only results", () => {
    const fields = { summary: "Delivered", commitSha: "a", mergeSha: "b", checks: [], deliveredAt: "2026-01-01T00:00:00Z", deliveryRevision: 1 };
    const material = { ...fields, kind: "materials" };
    const web = { ...fields, kind: "web", url: "http://localhost:3000", previewStatus: "running" };
    expect(deliverySchema.parse(material)).toEqual(material);
    expect(deliverySchema.parse(web)).toEqual(web);
    expect(deliverySchema.safeParse({ ...material, url: web.url }).success).toBe(false);
    expect(deliverySchema.safeParse({ ...web, url: undefined }).success).toBe(false);
  });
});
