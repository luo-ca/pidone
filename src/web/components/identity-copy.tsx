import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, LoaderCircle } from "lucide-react";
import { Button, cn } from "./ui";
import "./identity-copy.css";

type CopyAttempt = { value: string; operation: number; status: "pending" | "success" | "failure" };
type CopyState = CopyAttempt["status"];
const emptyPending: ReadonlySet<string> = new Set();

/** A single feedback slot per visible source (a control, or an entire session list). */
export function useIdentityCopy(scope: string | null, allowedValues?: ReadonlySet<string>) {
  const [feedback, setFeedback] = useState<CopyAttempt | null>(null);
  const [pendingValues, setPendingValues] = useState<ReadonlySet<string>>(emptyPending);
  const pending = useRef(new Map<string, CopyAttempt>());
  const current = useRef<CopyAttempt | null>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const update = useCallback((next: CopyAttempt | null) => {
    current.current = next;
    setFeedback(next);
  }, []);

  useLayoutEffect(() => {
    setFeedback(null);
    setPendingValues(emptyPending);
    return () => {
      current.current = null;
      pending.current.clear();
      clearTimeout(timer.current);
    };
  }, [scope]);
  useLayoutEffect(() => {
    if (!allowedValues) return;
    let removed = false;
    for (const value of pending.current.keys()) {
      if (!allowedValues.has(value)) removed = pending.current.delete(value) || removed;
    }
    if (removed) setPendingValues(new Set(pending.current.keys()));
    if (current.current && !allowedValues.has(current.current.value)) {
      clearTimeout(timer.current);
      update(null);
    }
  }, [allowedValues, update]);

  const copy = useCallback(async (value: string) => {
    if (scope === null || (allowedValues && !allowedValues.has(value))) return;
    if (pending.current.has(value)) return;
    clearTimeout(timer.current);
    const attempt: CopyAttempt = { value, operation: ++generation.current, status: "pending" };
    pending.current.set(value, attempt);
    setPendingValues(new Set(pending.current.keys()));
    update(attempt);
    let written = false;
    try {
      // Start in the original input event. A browser write already accepted cannot be undone.
      await navigator.clipboard.writeText(value);
      written = true;
    } catch { /* Absence and rejection both keep retry at the source. */ }
    if (pending.current.get(value) !== attempt) return;
    pending.current.delete(value);
    setPendingValues(new Set(pending.current.keys()));
    if (current.current !== attempt) return;
    const outcome = { ...attempt, status: written ? "success" : "failure" } as const;
    update(outcome);
    if (written) timer.current = setTimeout(() => {
      if (current.current === outcome) update(null);
    }, 2000);
  }, [scope, allowedValues, update]);

  return { copy, feedback, pendingValues };
}

export function IdentityCopyButton({ label, status, onCopy, className, size = 15, listHint }: {
  label: string;
  status?: CopyState;
  onCopy(): void;
  className?: string;
  size?: number;
  listHint?: string;
}) {
  const pending = status === "pending";
  const Icon = pending ? LoaderCircle : status === "success" ? Check : Copy;
  return <Button className={cn("identity-copy-button", className)} type="button" aria-label={label}
    aria-busy={pending || undefined} aria-disabled={pending || undefined} data-copy-state={status} data-tip={listHint}
    onClick={event => { event.stopPropagation(); if (!pending) onCopy(); }}>
    <Icon size={size} aria-hidden="true" />
  </Button>;
}

export function IdentityCopyFeedback({ feedback, success, failure, className }: {
  feedback: CopyAttempt | null;
  success: string;
  failure: string;
  className?: string;
}) {
  // The live region stays mounted. A new operation also replaces its text node
  // when the message is identical, without announcing the tooltip or the icon.
  const failed = feedback?.status === "failure";
  return <span data-copy-feedback={failed ? "failure" : feedback?.status === "success" ? "success" : undefined}
    className={cn("identity-feedback", className, !failed && "sr-only")} role="status" aria-atomic="true">
    {feedback && feedback.status !== "pending" && <span key={feedback.operation}>{failed ? failure : success}</span>}
  </span>;
}

export function IdentityCopy({ value, active = true, label, hint, success, failure, size }: {
  value: string;
  active?: boolean;
  label: string;
  hint?: string;
  success: string;
  failure: string;
  size?: number;
}) {
  const { copy, feedback } = useIdentityCopy(active ? value : null);
  return <>
    <span className="identity-copy">
      <IdentityCopyButton label={label} size={size} status={feedback?.status} onCopy={() => void copy(value)} />
      <span className="identity-tip" aria-hidden="true">{hint ?? label}</span>
    </span>
    <IdentityCopyFeedback feedback={feedback} success={success} failure={failure} />
  </>;
}
