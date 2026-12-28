import { expect, it } from "vitest";
import { readPreviewWindowSource, readPreviewWindowView } from "../src/web/components/preview-window.js";

it.each([
  ["?session=S-main&review=P-abc123-0", { kind: "review", session: "S-main", review: "P-abc123-0" }],
  ["?review=P-abc123-12&session=S-main", { kind: "review", session: "S-main", review: "P-abc123-12" }],
  ["?session=S-main&message=msg-abc&revision=1&variant=first", { kind: "message", session: "S-main", message: "msg-abc", revision: "1", variant: "first" }],
  ["?task=T-work&prototype=tasks%2FT-work%2Fattachments%2Fdemo-v1%2F", { kind: "task", task: "T-work", prototype: "tasks/T-work/attachments/demo-v1/" }],
])("accepts one complete preview source (%s)", (query, expected) => {
  expect(readPreviewWindowSource(query)).toEqual(expected);
});

it.each([
  "?review=P-abc123-1",
  "?session=S-main",
  "?session=&review=P-abc123-1",
  "?session=S-main&review=",
  "?session=S-main%2Fother&review=P-abc123-1",
  "?session=S-main&review=P-ABC123-1",
  "?session=S-main&review=P-abc123-01",
  "?session=S-main&review=P-abc123-100",
  "?session=S-main&review=P-abc123--1",
  "?session=S-main&review=P-abc123-1%2Finfo",
  "?session=S-main&session=S-main&review=P-abc123-1",
  "?session=S-main&review=P-abc123-1&r%65view=P-abc123-1",
  "?session=S-main&review=P-abc123-1&extra=1",
  "?session=S-main&review=P-abc123-1&message=msg-abc&revision=1&variant=first",
  "?session=S-main&review=P-abc123-1&task=T-work&prototype=tasks/T-work/attachments/demo-v1/",
  "?session=S-main&message=msg-abc&revision=1&variant=first&review=invalid",
  "?task=T-work&prototype=tasks/T-work/attachments/demo-v1/&review=invalid",
])("rejects incomplete, invalid, repeated, or mixed sources (%s)", query => {
  expect(readPreviewWindowSource(query)).toBeUndefined();
});

it("reads only a valid short view declaration from the window fragment", () => {
  const hash = (value: unknown) => "#" + encodeURIComponent(JSON.stringify(value));
  expect(readPreviewWindowView(hash({ screen: "review:details" }))).toEqual({ screen: "review:details" });
  expect(readPreviewWindowView(hash({ screen: "review:details", input: "unsubmitted input" }))).toBeUndefined();
  expect(readPreviewWindowView("#%invalid")).toBeUndefined();
  expect(readPreviewWindowView("")).toBeUndefined();
});
