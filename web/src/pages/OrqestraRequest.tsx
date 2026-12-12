import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Hand, ListChecks, Menu, PanelRightClose, Plus, RotateCcw, Users, Wallet, X } from "lucide-react";
import type { MissionView } from "@paperclipai/shared";
import { missionsApi } from "../api/missions";
import { approvalsApi } from "../api/approvals";
import { ApiError } from "../api/client";
import { useWorkspace } from "../context/WorkspaceContext";
import { queryKeys } from "../lib/queryKeys";
import { cn } from "../lib/utils";
import {
  attentionReason,
  canFollowUp,
  phaseHeadline,
  REQUIREMENT_COPY,
  requestStatus,
  sortRequests,
  stepCounts,
  STOP_COPY,
  type RequestStatus,
} from "../lib/status";
import { useRequestDocuments } from "../lib/useRequestDocuments";
import { Link, NavLink, useParams, useSearchParams } from "react-router-dom";
import { Button } from "@paperclipai/ui-kit/button";
import { Skeleton } from "@paperclipai/ui-kit/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@paperclipai/ui-kit/alert-dialog";
import { RaiseLimit } from "../components/RaiseLimit";
import { InteractionResolver } from "../components/InteractionResolver";
import { PageSkeleton } from "../components/PageSkeleton";
import { QueryErrorState, useQueryView } from "../components/QueryView";
import { ORQESTRA_NAV, OrqestraFrame, Wordmark } from "../components/OrqestraFrame";
import { CreditBalance } from "../components/CreditBalance";
import { StatusPill } from "../components/StatusPill";
import { BriefSummary, PlanReview } from "../components/PlanReview";
import { extraText, StartWorkDialog } from "../components/StartWorkDialog";
import { SpendMeter } from "../components/SpendMeter";
import { StepList, TeamList } from "../components/WorkProgress";
import { ResultsView } from "../components/ResultsView";

/** How often an unfinished request rechecks its state while the page is open. */
const LIVE_REFRESH_MS = 15_000;
/** How many requests the sidebar lists. */
const SIDEBAR_LIMIT = 50;

function errorText(error: unknown): string {
  return error instanceof ApiError || error instanceof Error ? error.message : "Something went wrong.";
}

/** M3 decision 8: what an updated plan changes, and what it adds to the cost. */
function RevisionChanges({ mission }: { mission: MissionView }) {
  const revision = mission.revision!;
  const groups: Array<[string, Array<{ title: string }>]> = [
    ["Updated steps", revision.changed],
    ["New steps", revision.added],
    ["Steps no longer needed", revision.removed],
    ["New team members", revision.newRoles],
  ];
  return (
    <div className="space-y-4">
      {mission.changeRequest ? (
        <p className="orq-reading whitespace-pre-wrap rounded-xl bg-orq-surface p-4 text-base text-orq-ink">{mission.changeRequest}</p>
      ) : null}
      <p className="text-base text-orq-ink">
        {revision.keptCount} {revision.keptCount === 1 ? "step stays" : "steps stay"} as {revision.keptCount === 1 ? "it is" : "they are"}. {extraText(mission)}
      </p>
      {groups.filter(([, items]) => items.length).map(([label, items]) => (
        <div key={label} className="space-y-1">
          <p className="text-sm font-medium text-orq-ink">{label}</p>
          <ul className="list-disc space-y-1 pl-5 text-base text-orq-ink">{items.map((item) => <li key={item.title}>{item.title}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}

/** M3 decision 17: the rounds of this request, oldest first. */
function Rounds({ mission }: { mission: MissionView }) {
  if (mission.rounds.length < 2) return null;
  return (
    <nav aria-label="Rounds of this request">
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        {mission.rounds.map((round) => (
          <li key={round.id}>
            {round.id === mission.id ? (
              <span aria-current="page" className="inline-flex min-h-11 items-center rounded-full bg-orq-accent px-3 font-medium text-orq-accent-foreground">Round {round.round}</span>
            ) : (
              <Link to={`/work/${round.id}`} className="orq-focus inline-flex min-h-11 items-center rounded-full border border-orq-border px-3 text-orq-ink-muted hover:text-orq-ink">
                Round {round.round}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function RequestActions({ mission }: { mission: MissionView }) {
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: (action: "cancel" | "retry" | "resume") => missionsApi[action](mission.companyId, mission.id, mission.phaseVersion),
    onSuccess: (next) => {
      queryClient.setQueryData(queryKeys.missions.detail(mission.companyId, mission.id), next);
      queryClient.invalidateQueries({ queryKey: queryKeys.missions.list(mission.companyId) });
    },
  });
  if (mission.terminalAt) return null;
  // These pauses end on their own: the budget incident or new credits continue the work.
  const budgetPause = mission.stop?.code === "execution_budget_reached" || mission.stop?.code === "credits_exhausted";
  // M4: a request in a shared project stops at its own limit; it continues with a larger one.
  const ownLimit = mission.phase === "paused" && mission.stop?.code === "mission_budget_reached";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {mission.phase === "blocked" ? (
          <Button variant="orq" className="min-h-11" onClick={() => run.mutate("retry")} disabled={run.isPending}>
            <RotateCcw aria-hidden="true" />Try again
          </Button>
        ) : null}
        {mission.phase === "paused" && !budgetPause && !ownLimit ? (
          <Button variant="orq" className="min-h-11" onClick={() => run.mutate("resume")} disabled={run.isPending}>Resume</Button>
        ) : null}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" className="min-h-11" disabled={run.isPending}>Cancel request</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancel this request?</AlertDialogTitle>
              <AlertDialogDescription>
                Your team stops working on it and any steps not yet done are cancelled. Spending already recorded stays. You can't restart a cancelled request, but you can send a new one.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep working</AlertDialogCancel>
              <AlertDialogAction onClick={() => run.mutate("cancel")}>Cancel request</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      {run.isError ? <p role="alert" className="text-sm text-orq-danger">Nothing changed: {errorText(run.error)}</p> : null}
      {ownLimit ? <RaiseLimit mission={mission} /> : null}
    </div>
  );
}


/** Approve or decline what planning is waiting on, right here. */
function RequirementDecision({ mission, approvalId }: { mission: MissionView; approvalId: string }) {
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: (approve: boolean) => (approve
      ? approvalsApi.approve(approvalId)
      : approvalsApi.reject(approvalId, "Declined from the request page")),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.missions.detail(mission.companyId, mission.id) }),
  });
  if (decide.isSuccess) return <p className="mt-1 text-sm text-orq-ink-muted">{decide.variables ? "Approved." : "Declined."}</p>;
  return (
    <span className="mt-2 flex flex-wrap items-center gap-2">
      <Button size="sm" variant="orq" className="min-h-11" disabled={decide.isPending} onClick={() => decide.mutate(true)}>Approve</Button>
      <Button size="sm" variant="outline" className="min-h-11" disabled={decide.isPending} onClick={() => decide.mutate(false)}>Decline</Button>
      {decide.isError ? <span role="alert" className="text-sm text-orq-danger">Nothing changed: {errorText(decide.error)}</span> : null}
    </span>
  );
}


/* ---------------- The conversation ---------------- */

/** The Planner's mark in the thread: the Orqestra monogram. */
function PlannerMark() {
  return (
    <span aria-hidden="true" className="orq-display flex size-9 shrink-0 items-center justify-center rounded-full bg-orq-ink text-base text-orq-surface">
      O<em>q</em>
    </span>
  );
}

/** What you wrote, on the right. */
function You({ label = "You", children }: { label?: string; children: ReactNode }) {
  return (
    <li className="flex justify-end">
      <div className="max-w-xl space-y-1">
        <p className="text-right text-xs text-orq-ink-muted">{label}</p>
        <div className="whitespace-pre-wrap rounded-3xl rounded-br-md bg-orq-stone px-5 py-3 text-base text-orq-ink">{children}</div>
      </div>
    </li>
  );
}

/** A message from your Planner. The words describe the request's real state; nothing here is invented. */
function Planner({ lead, children, live }: { lead: ReactNode; children?: ReactNode; live?: boolean }) {
  return (
    <li className="flex gap-3">
      <PlannerMark />
      <div className="min-w-0 flex-1 space-y-3">
        <p className="flex flex-wrap items-center gap-2 text-xs text-orq-ink-muted">
          <span className="font-medium text-orq-ink">Your Planner</span>
          <span className="rounded-full border border-orq-border px-2 py-0.5">AI</span>
        </p>
        <div className="text-base text-orq-ink" aria-live={live ? "polite" : undefined}>{lead}</div>
        {children}
      </div>
    </li>
  );
}

/** A card inside a Planner message: a plan, a decision, results. */
function ThreadCard({ title, children, id, tone = "paper" }: { title?: string; children: ReactNode; id?: string; tone?: "paper" | "attention" }) {
  return (
    <section
      id={id}
      aria-labelledby={id && title ? `${id}-title` : undefined}
      className={cn(
        "space-y-4 rounded-2xl border p-5 sm:p-6",
        tone === "attention" ? "border-orq-coral bg-orq-raised" : "border-orq-border bg-orq-raised",
      )}
    >
      {title ? <h2 id={id ? `${id}-title` : undefined} className="orq-display text-2xl text-orq-ink">{title}</h2> : null}
      {children}
    </section>
  );
}

function SystemLine({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 text-xs text-orq-ink-muted" role="note">
      <span className="h-px flex-1 bg-orq-border" aria-hidden="true" />
      <span className="text-center">{children}</span>
      <span className="h-px flex-1 bg-orq-border" aria-hidden="true" />
    </li>
  );
}

/** Shown while the Planner is still working on something: honest, with no made-up progress. */
function Working({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-orq-ink-muted">
      <span className="inline-flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="size-1.5 rounded-full bg-orq-ink-muted motion-safe:animate-pulse" />
        ))}
      </span>
      {children}
    </span>
  );
}

type Panel = "progress" | "team" | "spending";
const PANELS: Array<{ key: Panel; label: string; icon: typeof ListChecks }> = [
  { key: "progress", label: "Progress", icon: ListChecks },
  { key: "team", label: "Team", icon: Users },
  { key: "spending", label: "Spending", icon: Wallet },
];

function Thread({ mission, openPanel }: { mission: MissionView; openPanel: (panel: Panel) => void }) {
  const { brief, plan, report } = useRequestDocuments(mission);
  const showResults = mission.phase === "completed" || (mission.terminalAt !== null && mission.execution !== null);
  const showPlan = !!mission.plan && !mission.execution;
  const personRequirements = mission.phase === "awaiting_strategist" ? mission.requirements : [];
  const reason = attentionReason(mission);
  const counts = stepCounts(mission);
  const stoppedHere = mission.phase === "blocked" || mission.phase === "paused";
  // The reason is said by the card that asks for it; only otherwise does the Planner say it on its own.
  const reasonCovered = !!mission.openInteraction || mission.pendingConfirmations.length > 0 || mission.phase === "approved" || stoppedHere;

  return (
    <>
      <You label={mission.rounds.length > 1 ? `You · Round ${mission.round}` : "You"}>{mission.prompt}</You>

      {mission.brief ? (
        <Planner lead="Here's what I understood from your request.">
          <ThreadCard>
            {brief.isLoading ? <Skeleton className="h-24" /> : brief.data ? <BriefSummary brief={brief.data} /> : (
              <p className="text-sm text-orq-ink-muted">The summary couldn't be loaded. The full brief is on the request's task.</p>
            )}
          </ThreadCard>
        </Planner>
      ) : !mission.terminalAt && !personRequirements.length ? (
        <Planner lead={<Working>Reading your request. A summary appears here when it's ready.</Working>} live />
      ) : null}

      {personRequirements.length ? (
        <Planner lead={personRequirements.some((requirement) => requirement.approvalId) ? "Before planning can start, I need your OK." : "Planning hasn't started yet."}>
          <ThreadCard title="Before planning can start" tone={personRequirements.some((requirement) => requirement.approvalId) ? "attention" : "paper"}>
            <ul className="list-disc space-y-1.5 pl-5 text-base text-orq-ink">
              {personRequirements.map((requirement) => (
                <li key={requirement.code}>
                  {REQUIREMENT_COPY[requirement.code] ?? "Your Planner needs attention."}
                  {requirement.approvalId ? <RequirementDecision mission={mission} approvalId={requirement.approvalId} /> : null}
                </li>
              ))}
            </ul>
          </ThreadCard>
        </Planner>
      ) : null}

      {showPlan ? (
        <Planner lead="Here's the plan: the steps, who does them and what it should cost.">
          <ThreadCard title="The plan">
            {plan.isLoading ? <Skeleton className="h-40" /> : <PlanReview mission={mission} plan={plan.data ?? null} />}
          </ThreadCard>
        </Planner>
      ) : null}

      {mission.changeRequest && (mission.revision || mission.phase === "replanning") ? <You label="You asked for changes">{mission.changeRequest}</You> : null}
      {mission.revision ? (
        <Planner lead="Here's what your changes would do.">
          <ThreadCard title="What changes" id="orq-revision"><RevisionChanges mission={mission} /></ThreadCard>
        </Planner>
      ) : mission.phase === "replanning" && mission.changeRequest ? (
        <Planner lead={<Working>Updating the plan. Your team keeps going meanwhile.</Working>} live />
      ) : null}

      {mission.openInteraction ? (
        <Planner lead={mission.phase === "awaiting_approval" ? "Over to you." : "A few questions before I plan this."}>
          <ThreadCard title={mission.phase === "awaiting_approval" ? (mission.revision ? "Approve the changes" : "Approve the plan") : "A few questions"} id="orq-decision" tone="attention">
            <p className="text-sm text-orq-ink-muted">
              {mission.phase === "awaiting_approval"
                ? mission.revision
                  ? "Read what changes above, then approve it or ask for something different. Approving spends nothing and changes nothing yet."
                  : "Read the plan above, then approve it or ask for a different one. Approving spends nothing."
                : "Your answers help the Planner get it right."}
            </p>
            <InteractionResolver mission={mission} interactionId={mission.openInteraction.id} />
          </ThreadCard>
        </Planner>
      ) : null}

      {mission.phase === "approved" ? (
        <Planner lead={mission.revisionPending ? "Your changes are approved." : "Your plan is approved."}>
          <ThreadCard title={mission.revisionPending ? "Ready to apply" : "Ready to start"} id="orq-start" tone="attention">
            <p className="text-base text-orq-ink-muted">
              {mission.revisionPending
                ? "Check the spending limit and apply them when you're ready. Until then your team keeps working on the current plan."
                : "Set a spending limit and start when you're ready."}
            </p>
            <StartWorkDialog mission={mission} />
          </ThreadCard>
        </Planner>
      ) : null}

      {mission.execution ? <SystemLine>Work started</SystemLine> : null}

      {mission.execution && !showResults ? (
        <Planner lead={phaseHeadline(mission)} live>
          <ThreadCard>
            <p className="orq-display text-3xl text-orq-ink">
              {counts.done} of {counts.total} {counts.total === 1 ? "step" : "steps"} done
            </p>
            <p className="text-sm text-orq-ink-muted">
              {counts.active ? `${counts.active} in progress. ` : ""}{counts.blocked ? `${counts.blocked} waiting on an earlier step.` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => openPanel("progress")}><ListChecks aria-hidden="true" />See every step</Button>
              {mission.team.length ? <Button variant="outline" className="min-h-11" onClick={() => openPanel("team")}><Users aria-hidden="true" />Your team</Button> : null}
            </div>
          </ThreadCard>
        </Planner>
      ) : null}

      {mission.pendingConfirmations.map((confirmation) => (
        <Planner key={confirmation.interactionId} lead="A step is waiting for your OK before it acts.">
          <ThreadCard title="Confirm a step" id={`orq-confirm-${confirmation.interactionId}`} tone="attention">
            <p className="text-sm text-orq-ink-muted">A step of this request waits for your OK before it acts, such as publishing a result.</p>
            <InteractionResolver mission={mission} interactionId={confirmation.interactionId} issueId={confirmation.issueId} />
          </ThreadCard>
        </Planner>
      ))}

      {stoppedHere && !mission.terminalAt ? (
        <Planner lead={reason ?? phaseHeadline(mission)}>
          <ThreadCard tone="attention"><RequestActions mission={mission} /></ThreadCard>
        </Planner>
      ) : null}

      {reason && !reasonCovered ? (
        <Planner lead={<span className="inline-flex items-start gap-2"><Hand className="mt-1 size-4 shrink-0 text-orq-warn" aria-hidden="true" /><span><span className="font-medium">Needs you. </span>{reason}</span></span>} />
      ) : null}

      {showResults ? (
        <Planner lead={mission.phase === "completed" ? "Your results are ready." : "Here's what was finished before work stopped."}>
          <ResultsView mission={mission} brief={brief.data ?? null} plan={plan.data ?? null} report={report.data ?? null} />
        </Planner>
      ) : null}

      {mission.stop && mission.terminalAt ? <SystemLine>{STOP_COPY[mission.stop.code]}</SystemLine> : null}
    </>
  );
}

/** Ask for changes from the conversation (M3). The Planner revises the plan; you approve it first. */
function ChangeComposer({ mission }: { mission: MissionView }) {
  const queryClient = useQueryClient();
  const fieldId = useId();
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const send = useMutation({
    mutationFn: () => missionsApi.requestChanges(mission.companyId, mission.id, mission.phaseVersion, text.trim()),
    onSuccess: (next) => {
      queryClient.setQueryData(queryKeys.missions.detail(mission.companyId, mission.id), next);
      queryClient.invalidateQueries({ queryKey: queryKeys.missions.list(mission.companyId) });
      setText("");
    },
  });
  // The box grows with what you write, up to a few lines.
  useEffect(() => {
    const field = textareaRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 200)}px`;
  }, [text]);

  const left = mission.replans.max - mission.replans.count;
  const canSend = !!text.trim() && !send.isPending && left > 0;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) send.mutate();
      }}
      className="space-y-2"
    >
      <div className="flex items-end gap-2 rounded-3xl border border-orq-border bg-orq-raised p-2 pl-5 shadow-orq-lift focus-within:border-orq-ink">
        <label htmlFor={fieldId} className="sr-only">Ask for changes</label>
        <textarea
          id={fieldId}
          ref={textareaRef}
          rows={1}
          value={text}
          maxLength={5000}
          disabled={left <= 0}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (canSend) send.mutate();
            }
          }}
          placeholder={left > 0 ? "Ask for changes to this request…" : "You've used every change for this request."}
          aria-describedby={`${fieldId}-hint`}
          className="max-h-52 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-base text-orq-ink outline-none placeholder:text-orq-ink-muted"
        />
        <Button type="submit" variant="orq" size="icon" className="size-11" disabled={!canSend} aria-label="Send changes">
          <ArrowUp aria-hidden="true" />
        </Button>
      </div>
      <p id={`${fieldId}-hint`} className="px-4 text-xs text-orq-ink-muted" aria-live="polite">
        {send.isError
          ? <span role="alert" className="text-orq-danger">Nothing changed: {errorText(send.error)}</span>
          : send.isPending
            ? "Sending your changes…"
            : `Your Planner updates the plan while your team keeps working, and you approve it before anything switches. ${left === 1 ? "This is the last change you can ask for." : `${left} changes left.`}`}
      </p>
    </form>
  );
}

/** What the composer area says when changes can't be asked for right now. */
function ComposerNote({ mission }: { mission: MissionView }) {
  let note: string;
  if (canFollowUp(mission)) note = "This request is finished. Use the results above to follow up with a new round.";
  else if (mission.terminalAt) note = "This request has stopped. Start a new request from Home whenever you're ready.";
  else if (mission.openInteraction) note = "Answer the card above to keep things moving.";
  else if (mission.phase === "approved") note = "Start work from the card above. You can ask for changes once work is running.";
  else if (!mission.execution) note = "You can ask for changes once your plan is approved and work has started.";
  else note = phaseHeadline(mission);
  return <p className="rounded-full border border-orq-border bg-orq-raised px-5 py-3 text-sm text-orq-ink-muted">{note}</p>;
}

/* ---------------- Sidebar and side panel ---------------- */

const STATUS_DOT: Record<RequestStatus, string> = {
  needs_you: "bg-orq-coral rotate-45 rounded-sm",
  planning: "border-2 border-orq-accent rounded-full",
  working: "bg-orq-accent rounded-full",
  done: "bg-orq-sage rounded-full",
  stopped: "bg-orq-ink-muted rounded-sm",
};

function RequestSidebar({ companyId, open, onClose }: { companyId: string; open: boolean; onClose: () => void }) {
  const listQuery = useQuery({
    queryKey: queryKeys.missions.page(companyId, { limit: SIDEBAR_LIMIT }),
    queryFn: () => missionsApi.list(companyId, { limit: SIDEBAR_LIMIT }),
  });
  const view = useQueryView(listQuery);
  const items = useMemo(() => sortRequests(listQuery.data?.items ?? []), [listQuery.data]);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {open ? <div className="fixed inset-0 z-40 bg-orq-ink/30 lg:hidden" aria-hidden="true" onClick={onClose} /> : null}
      <aside
        aria-label="Your requests"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-(--orq-sidebar-width) flex-col border-r border-orq-border bg-orq-raised transition-transform lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex min-h-16 items-center justify-between gap-2 px-5">
          <Wordmark />
          <Button ref={closeRef} variant="ghost" size="icon" className="size-11 lg:hidden" onClick={onClose} aria-label="Close the list">
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="px-3">
          <Link to="/" className="orq-focus flex min-h-11 items-center gap-2 rounded-full border border-orq-border px-4 text-sm text-orq-ink hover:border-orq-ink">
            <Plus className="size-4" aria-hidden="true" />New request
          </Link>
        </div>
        <nav aria-label="Requests" className="mt-4 min-h-0 flex-1 overflow-y-auto px-3">
          <p className="orq-kicker px-2 pb-2">Requests</p>
          {listQuery.isLoading ? (
            <div className="space-y-2 px-2">{[0, 1, 2].map((key) => <Skeleton key={key} className="h-8 rounded-lg" />)}</div>
          ) : view.kind === "error" ? (
            <QueryErrorState error={view.error} action="load your requests" onRetry={view.retry} retrying={view.isFetching} />
          ) : (
            <ul className="space-y-0.5">
              {items.map((item) => {
                const status = requestStatus(item);
                return (
                  <li key={item.id}>
                    <NavLink
                      to={`/work/${item.id}`}
                      onClick={onClose}
                      className={({ isActive }) => cn(
                        "orq-focus flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors",
                        isActive ? "bg-orq-stone text-orq-ink" : "text-orq-ink-muted hover:bg-orq-stone/60 hover:text-orq-ink",
                      )}
                    >
                      <span className={cn("size-2 shrink-0", STATUS_DOT[status])} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      {status === "needs_you" ? <span className="sr-only">(needs you)</span> : null}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          )}
        </nav>
        <nav aria-label="Orqestra" className="border-t border-orq-border p-3">
          <ul className="grid grid-cols-2 gap-0.5">
            {ORQESTRA_NAV.filter((item) => item.to !== "/chat" && item.to !== "/automations").map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end className="orq-focus flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-orq-ink-muted hover:bg-orq-stone hover:text-orq-ink">
                  <item.icon className="size-4" aria-hidden="true" />{item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="mt-2 px-1"><CreditBalance /></div>
        </nav>
      </aside>
    </>
  );
}

function SidePanel({ mission, panel, onPanel, onClose }: { mission: MissionView; panel: Panel; onPanel: (panel: Panel) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A dialog open over the panel handles its own Escape.
      if (event.key === "Escape" && !document.querySelector("[role=alertdialog],[role=dialog]")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-40 bg-orq-ink/30 xl:hidden" aria-hidden="true" onClick={onClose} />
      <aside
        aria-label="Request details"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-orq-border bg-orq-raised xl:static xl:z-auto xl:w-96 xl:max-w-none"
      >
        <div className="flex min-h-16 items-center gap-1 border-b border-orq-border px-3">
          <div role="tablist" aria-label="Request details" className="flex flex-1 gap-1">
            {PANELS.map((item) => (
              <button
                key={item.key}
                role="tab"
                type="button"
                aria-selected={panel === item.key}
                onClick={() => onPanel(item.key)}
                className={cn(
                  "orq-focus inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm",
                  panel === item.key ? "bg-orq-ink text-orq-surface" : "text-orq-ink-muted hover:bg-orq-stone hover:text-orq-ink",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="icon" className="size-11" onClick={onClose} aria-label="Close details">
            <PanelRightClose aria-hidden="true" />
          </Button>
        </div>
        <div role="tabpanel" aria-label={PANELS.find((item) => item.key === panel)?.label} className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          {panel === "progress" ? (
            mission.execution ? <StepList mission={mission} /> : <p className="text-base text-orq-ink-muted">Steps appear here once work starts.</p>
          ) : null}
          {panel === "team" ? (
            mission.team.length ? <TeamList mission={mission} /> : <p className="text-base text-orq-ink-muted">Your team is chosen with the plan. It appears here once the plan is ready.</p>
          ) : null}
          {panel === "spending" ? (
            <>
              <SpendMeter mission={mission} />
              {mission.phase === "blocked" || mission.phase === "paused" ? null : (
                <div className="border-t border-orq-border pt-5"><RequestActions mission={mission} /></div>
              )}
            </>
          ) : null}
        </div>
      </aside>
    </>
  );
}

/* ---------------- The page ---------------- */

function isPanel(value: string | null): value is Panel {
  return value === "progress" || value === "team" || value === "spending";
}

function Conversation({ mission, onMenu }: { mission: MissionView; onMenu: () => void }) {
  const [params, setParams] = useSearchParams();
  const panelParam = params.get("panel");
  const panel = isPanel(panelParam) ? panelParam : null;
  const setPanel = useCallback((next: Panel | null) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next) copy.set("panel", next);
      else copy.delete("panel");
      return copy;
    }, { replace: true });
  }, [setParams]);
  const closePanel = useCallback(() => setPanel(null), [setPanel]);

  // Keep the latest message in view when the request moves on.
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [mission.id, mission.phase, mission.phaseVersion]);

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 items-center gap-2 border-b border-orq-border px-3 sm:px-5">
          <Button variant="ghost" size="icon" className="size-11 lg:hidden" onClick={onMenu} aria-label="Open your requests">
            <Menu aria-hidden="true" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="orq-display truncate text-2xl text-orq-ink">{mission.title}</h1>
          </div>
          <StatusPill status={requestStatus(mission)} className="hidden sm:inline-flex" />
          <nav aria-label="Request views" className="flex gap-1">
            {PANELS.map((item) => (
              <Button
                key={item.key}
                variant="ghost"
                className={cn("min-h-11 px-3", panel === item.key && "bg-orq-stone")}
                aria-pressed={panel === item.key}
                onClick={() => setPanel(panel === item.key ? null : item.key)}
              >
                <item.icon aria-hidden="true" />
                <span className="sr-only 2xl:not-sr-only">{item.label}</span>
              </Button>
            ))}
          </nav>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:px-6">
            <div className="mb-8 space-y-3">
              <StatusPill status={requestStatus(mission)} className="sm:hidden" />
              <p className="text-sm text-orq-ink-muted">{phaseHeadline(mission)}</p>
              <Rounds mission={mission} />
            </div>
            <ol aria-label="Conversation" className="space-y-8">
              <Thread mission={mission} openPanel={setPanel} />
            </ol>
            <div ref={endRef} />
          </div>
        </div>

        <div className="border-t border-orq-border bg-orq-surface px-4 pb-4 pt-3 sm:px-6">
          <div className="mx-auto w-full max-w-3xl space-y-2">
            {mission.canRequestChanges ? <ChangeComposer mission={mission} /> : <ComposerNote mission={mission} />}
            <p className="text-center text-xs text-orq-ink-muted">Your specialists are AI. Check anything important before you use it.</p>
          </div>
        </div>
      </div>
      {panel ? <SidePanel mission={mission} panel={panel} onPanel={setPanel} onClose={closePanel} /> : null}
    </div>
  );
}

export function OrqestraRequest() {
  const { missionId } = useParams<{ missionId: string }>();
  const { companyId: selectedCompanyId } = useWorkspace();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const missionQuery = useQuery({
    queryKey: queryKeys.missions.detail(selectedCompanyId ?? "", missionId ?? ""),
    queryFn: () => missionsApi.get(selectedCompanyId!, missionId!),
    enabled: !!selectedCompanyId && !!missionId,
    refetchInterval: (query) => (query.state.data && query.state.data.terminalAt === null ? LIVE_REFRESH_MS : false),
  });
  const view = useQueryView(missionQuery);
  const mission = missionQuery.data;

  let content: ReactNode;
  if (missionQuery.isLoading || view.kind === "reconnecting") {
    content = <div className="mx-auto w-full max-w-3xl flex-1 px-4 pt-16"><PageSkeleton variant="detail" /></div>;
  } else if (view.kind === "error" || !mission) {
    content = (
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pt-16">
        <QueryErrorState size="page" error={view.kind === "error" ? view.error : null} action="load this request" onRetry={view.retry} retrying={view.isFetching} />
      </div>
    );
  } else {
    content = <Conversation key={mission.id} mission={mission} onMenu={() => setMenuOpen(true)} />;
  }

  return (
    <OrqestraFrame title={mission?.title ?? "Request"} layout="app">
      <div className="flex h-dvh">
        {selectedCompanyId ? <RequestSidebar companyId={selectedCompanyId} open={menuOpen} onClose={closeMenu} /> : null}
        {content}
      </div>
    </OrqestraFrame>
  );
}
