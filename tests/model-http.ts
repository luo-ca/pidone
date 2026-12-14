function anthropicResponse(block: unknown, deltas: unknown[], ending: string | { type: string; message: string }) {
  const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  const content = [event("message_start", { type: "message_start", message: { id: "test-message", type: "message", role: "assistant", model: "test-model", content: [], usage: { input_tokens: 1, output_tokens: 0 } } }),
    event("content_block_start", { type: "content_block_start", index: 0, content_block: block }),
    ...deltas.map(delta => event("content_block_delta", { type: "content_block_delta", index: 0, delta })),
    event("content_block_stop", { type: "content_block_stop", index: 0 })].join("");
  if (typeof ending !== "string") return content + event("error", { type: "error", error: ending });
  return content +
    event("message_delta", { type: "message_delta", delta: { stop_reason: ending, stop_sequence: null }, usage: { output_tokens: 1 } }) +
    event("message_stop", { type: "message_stop" });
}

export function anthropicTextResponse(text: string | string[] = "OK", stopReason: "end_turn" | "max_tokens" = "end_turn") {
  return anthropicResponse({ type: "text", text: "" }, (Array.isArray(text) ? text : [text]).map(chunk => ({ type: "text_delta", text: chunk })), stopReason);
}

export function anthropicInterruptedText(text: string) {
  return anthropicResponse({ type: "text", text: "" }, [{ type: "text_delta", text }],
    { type: "overloaded_error", message: "overloaded, try again later" });
}

export function anthropicToolResponse(name: string, input: unknown, stopReason: "tool_use" | "max_tokens" = "tool_use") {
  return anthropicResponse({ type: "tool_use", id: "toolu_fixture", name, input: {} },
    [{ type: "input_json_delta", partial_json: JSON.stringify(input) }], stopReason);
}
