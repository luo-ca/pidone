import type { ReviewAttention } from "../shared/delivery";
import { currentProjectId, isProjectPreview } from "./project-context";

// Notifications and the message center share navigation; the shell validates
// destinations and must check the signal before committing a view change.
export type OpenMessageSource = (sessionId: string, messageId: string, signal: AbortSignal) => Promise<boolean>;
export type ReviewDestination = Readonly<Pick<ReviewAttention, "taskId" | "revision">>;
export type OpenReview = (destination: ReviewDestination, signal: AbortSignal) => Promise<boolean>;
let open: OpenMessageSource | undefined;
let sourceGeneration = 0;
export const messageSourceGeneration = () => sourceGeneration;
let openReview: OpenReview | undefined;
type NavigationOwner = OpenMessageSource | OpenReview | undefined;
let active: { controller: AbortController; owner: NavigationOwner } | undefined;

function cancelOwnedNavigation(handler: NavigationOwner) {
  if (handler && active?.owner === handler) active.controller.abort();
}

export function registerMessageNavigation(handler: OpenMessageSource) {
  cancelOwnedNavigation(open);
  open = handler;
  return () => { if (open === handler) { open = undefined; cancelOwnedNavigation(handler); } };
}

export function registerReviewNavigation(handler: OpenReview) {
  cancelOwnedNavigation(openReview);
  openReview = handler;
  return () => { if (openReview === handler) { openReview = undefined; cancelOwnedNavigation(handler); } };
}

async function navigate(owner: NavigationOwner, run: (signal: AbortSignal) => Promise<boolean> | false): Promise<boolean> {
  active?.controller.abort();
  const request = { controller: new AbortController(), owner };
  active = request;
  const { signal } = request.controller;
  try {
    const found = await run(signal);
    signal.throwIfAborted();
    return found;
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    if (active === request) active = undefined;
  }
}

export function openSource(sessionId: string, messageId: string): Promise<boolean> {
  sourceGeneration++;
  const handler = open;
  return navigate(handler, signal => handler ? handler(sessionId, messageId, signal) : false);
}

export function openReviewAttention(attention: ReviewDestination): Promise<boolean> {
  const handler = openReview;
  return navigate(handler, signal => {
    if (!handler || !currentProjectId || isProjectPreview || typeof attention?.taskId !== "string" ||
        !/^T-[a-z0-9-]+$/i.test(attention.taskId) || !Number.isSafeInteger(attention.revision) || attention.revision < 1)
      return false;
    // Pass only the version identity, never presentation data or controls.
    return handler({ taskId: attention.taskId, revision: attention.revision }, signal);
  });
}

export function openMessageTarget(target: { sessionId: string; id: string; reviewAttention?: ReviewDestination | null }): Promise<boolean> {
  return target.reviewAttention != null
    ? openReviewAttention(target.reviewAttention)
    : openSource(target.sessionId, target.id);
}
