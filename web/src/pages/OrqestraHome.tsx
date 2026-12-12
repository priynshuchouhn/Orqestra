import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Hand } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { missionsApi } from "../api/missions";
import { useWorkspace } from "../context/WorkspaceContext";
import { queryKeys } from "../lib/queryKeys";
import { DISCOVER_CATEGORIES, HOME_EXAMPLE_PROMPTS } from "../lib/discover";
import { HOW_IT_WORKS, IN_CONTROL, PLATFORM_FACTS, PLATFORM_INTRO } from "../lib/platform";
import { requestStatus, sortRequests } from "../lib/status";
import { cn } from "../lib/utils";
import { OrqestraFrame } from "../components/OrqestraFrame";
import { RequestComposer, type RequestComposerSeed } from "../components/RequestComposer";

/** How many of the newest requests Home reads to find the ones that need you. */
const RECENT_POOL = 50;

/** Router state other pages pass to prefill the request box (Discover, "Ask for changes", drafts). */
export function seedFromLocation(state: unknown): RequestComposerSeed | null {
  if (!state || typeof state !== "object") return null;
  const value = state as { prompt?: unknown; followUpOf?: unknown; draftId?: unknown };
  if (typeof value.prompt !== "string") return null;
  const followUpOf = value.followUpOf && typeof value.followUpOf === "object"
    && typeof (value.followUpOf as { id?: unknown }).id === "string"
    && typeof (value.followUpOf as { title?: unknown }).title === "string"
    ? value.followUpOf as { id: string; title: string }
    : null;
  return { prompt: value.prompt, followUpOf, draftId: typeof value.draftId === "string" ? value.draftId : null };
}

function greeting(name: string | null | undefined): string {
  const hour = new Date().getHours();
  const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

function scrollToComposer() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  document.getElementById("orq-request-box")?.querySelector("textarea")?.focus({ preventScroll: true });
}

/** A slim line when requests are waiting for you; nothing otherwise. */
function NeedsYou({ companyId }: { companyId: string }) {
  const listQuery = useQuery({
    queryKey: queryKeys.missions.page(companyId, { limit: RECENT_POOL }),
    queryFn: () => missionsApi.list(companyId, { limit: RECENT_POOL }),
  });
  const waiting = useMemo(
    () => sortRequests(listQuery.data?.items ?? []).filter((item) => requestStatus(item) === "needs_you"),
    [listQuery.data],
  );
  if (listQuery.isError) {
    return <p role="status" className="text-sm text-orq-ink-muted">Your requests didn't load. <Link to="/work" className="orq-focus underline underline-offset-2">Open My Work</Link></p>;
  }
  if (!waiting.length) return null;
  const first = waiting[0]!;
  return (
    <Link
      to={waiting.length === 1 ? `/work/${first.id}` : "/work"}
      className="orq-focus group flex min-h-14 items-center gap-3 rounded-full border border-orq-border bg-orq-raised py-2 pl-3 pr-5 text-left transition-colors hover:border-orq-ink"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-orq-warn-soft text-orq-warn"><Hand className="size-4" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1 text-sm text-orq-ink">
        <span className="font-medium">{waiting.length === 1 ? "A request needs you: " : `${waiting.length} requests need you. `}</span>
        <span className="text-orq-ink-muted">{waiting.length === 1 ? first.title : "Open My Work to see them."}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-orq-ink-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}

function Hero({ companyId, seed }: { companyId: string; seed: RequestComposerSeed | null }) {
  const { user } = useWorkspace();
  return (
    <section aria-labelledby="orq-hero" className="orq-page mx-auto px-4 pb-16 pt-12 md:px-6 lg:px-10 lg:pt-20">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <p className="orq-kicker">{greeting(user.name)}</p>
          <h1 id="orq-hero" className="orq-display text-5xl text-orq-ink sm:text-6xl lg:text-7xl">
            Big ideas deserve <em>a team.</em>
          </h1>
          <p className="max-w-md text-lg text-orq-ink-muted">
            What do you need done? Describe it in your own words. You'll see a plan and a cost estimate before any work starts.
          </p>
        </div>
        <div id="orq-request-box" className="space-y-4 lg:col-span-7 lg:pt-4">
          <NeedsYou companyId={companyId} />
          <RequestComposer companyId={companyId} seed={seed} examples={seed ? [] : HOME_EXAMPLE_PROMPTS} />
        </div>
      </div>
    </section>
  );
}

function PlatformIntro() {
  return (
    <section aria-labelledby="orq-about" className="orq-page mx-auto px-4 py-16 md:px-6 lg:px-10 lg:py-24">
      <div className="grid gap-8 lg:grid-cols-12">
        <h2 id="orq-about" className="orq-kicker lg:col-span-3">What Orqestra is</h2>
        <div className="lg:col-span-9">
          <p className="orq-display text-3xl text-orq-ink sm:text-4xl lg:text-5xl">{PLATFORM_INTRO}</p>
          <dl className="mt-12 grid border-t border-orq-ink sm:grid-cols-3 sm:gap-8">
            {PLATFORM_FACTS.map((fact) => (
              <div key={fact.mark} className="flex gap-4 border-b border-orq-border py-5 sm:block sm:border-b-0">
                <dt className="orq-display text-4xl text-orq-ink sm:text-5xl">{fact.mark}</dt>
                <dd className="text-base text-orq-ink-muted sm:mt-3">{fact.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/* The drawn cards beside each step: plain shapes in Studio tokens, no real data. */
function Sheet({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div aria-hidden="true" className={cn("w-full max-w-56 border border-orq-border bg-orq-raised p-4 shadow-orq-lift", className)}>{children}</div>;
}
function Bar({ className }: { className?: string }) {
  return <span className={cn("block h-1.5 rounded-full bg-orq-stone", className)} />;
}
const ILLUSTRATIONS = [
  <Sheet key="a" className="-rotate-2">
    <p className="orq-kicker">Your request</p>
    <p className="orq-display mt-2 text-lg text-orq-ink">“Plan a month of posts for my bakery.”</p>
    <div className="mt-3 flex gap-1"><span className="rounded-full bg-orq-accent-soft px-2 py-0.5 text-xs text-orq-accent">Files: 2</span></div>
  </Sheet>,
  <Sheet key="b">
    <p className="orq-kicker">The plan</p>
    {["Research", "Calendar", "Captions", "Review"].map((step, index) => (
      <div key={step} className="flex items-center gap-2 border-b border-orq-border py-1.5 text-xs text-orq-ink">
        <span className="orq-display text-orq-ink-muted">0{index + 1}</span>{step}
      </div>
    ))}
    <p className="mt-2 text-xs text-orq-ink-muted">Estimate shown here</p>
  </Sheet>,
  <Sheet key="c">
    <p className="orq-kicker">Start work</p>
    <div className="mt-3 flex items-center justify-between border-t border-orq-ink pt-2 text-xs text-orq-ink">Spending limit<Bar className="w-12" /></div>
    <div className="mt-3 grid h-8 place-items-center rounded-full bg-orq-accent text-xs text-orq-accent-foreground">Approve and start</div>
  </Sheet>,
  <div key="d" aria-hidden="true" className="flex w-full max-w-60 flex-col gap-2">
    <span className="self-end rounded-2xl rounded-br-sm bg-orq-stone px-3 py-1.5 text-xs text-orq-ink">Can it be warmer?</span>
    <span className="rounded-2xl rounded-tl-sm border border-orq-border bg-orq-raised px-3 py-2 text-xs text-orq-ink">Step 3 of 4 done. Captions are next.</span>
    <span className="flex items-center gap-1 rounded-2xl rounded-tl-sm border border-orq-border bg-orq-raised px-3 py-2 text-xs text-orq-success"><span className="size-2 rounded-full bg-orq-sage" />Results are ready</span>
  </div>,
];

function HowItWorks() {
  return (
    <section aria-labelledby="orq-how" className="border-y border-orq-border bg-orq-raised">
      <div className="orq-page mx-auto px-4 py-16 md:px-6 lg:px-10 lg:py-24">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4 border-b border-orq-ink pb-5">
          <h2 id="orq-how" className="orq-display text-4xl text-orq-ink sm:text-5xl">How it <em>works</em></h2>
          <p className="text-sm text-orq-ink-muted">From one sentence to finished work</p>
        </div>
        <ol className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-7">
          {HOW_IT_WORKS.map((step, index) => (
            <li key={step.title} className="space-y-3">
              <div className="mb-5 grid aspect-4/3 place-items-center overflow-hidden border border-orq-border bg-orq-surface p-6">{ILLUSTRATIONS[index]}</div>
              <span className="orq-display text-lg text-orq-ink-muted">0{index + 1}</span>
              <h3 className="orq-display text-2xl text-orq-ink">{step.title}</h3>
              <p className="text-base text-orq-ink-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function WhatYouCanAsk({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <section aria-labelledby="orq-kinds" className="orq-page mx-auto px-4 py-16 md:px-6 lg:px-10 lg:py-24">
      <div className="mb-10 grid gap-6 lg:grid-cols-12 lg:items-end">
        <div className="space-y-4 lg:col-span-7">
          <p className="orq-kicker">The specialists</p>
          <h2 id="orq-kinds" className="orq-display text-5xl text-orq-ink sm:text-6xl">A team that <em>fits the job.</em></h2>
        </div>
        <p className="text-base text-orq-ink-muted lg:col-span-4 lg:col-start-9">
          Your Planner brings in only the specialists a request needs, and they hand work to each other so you don't have to. Pick one to start from an example.
        </p>
      </div>
      <ul className="grid border-t border-orq-ink sm:grid-cols-2 lg:grid-cols-3">
        {DISCOVER_CATEGORIES.filter((category) => category.prompts.length).slice(0, 9).map((category) => (
          <li key={category.key} className="border-b border-orq-border">
            <button
              type="button"
              onClick={() => onPick(category.prompts[0]!)}
              className="orq-focus group flex min-h-11 w-full items-start gap-4 py-6 pr-4 text-left"
            >
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-orq-stone text-orq-ink transition-colors group-hover:bg-orq-accent group-hover:text-orq-accent-foreground">
                <category.icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="orq-display block text-2xl text-orq-ink">{category.title}</span>
                <span className="block text-sm text-orq-ink-muted">{category.description}</span>
              </span>
              <ArrowUpRight className="mt-1 size-4 shrink-0 text-orq-ink-muted group-hover:text-orq-accent" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <Link to="/discover" className="orq-focus mt-8 inline-flex min-h-11 items-center gap-1 border-b border-orq-ink text-sm text-orq-ink">
        Browse every starting point <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  );
}

function InControl() {
  return (
    <section aria-labelledby="orq-control" className="bg-orq-night text-orq-night-ink">
      <div className="orq-page mx-auto grid gap-12 px-4 py-16 md:px-6 lg:grid-cols-12 lg:px-10 lg:py-24">
        <div className="space-y-5 lg:col-span-5">
          <p className="orq-kicker text-orq-night-muted">You stay in control</p>
          <h2 id="orq-control" className="orq-display text-5xl sm:text-6xl">Nothing moves <em>without you.</em></h2>
          <p className="max-w-md text-lg text-orq-night-muted">A team that works on its own, with the decisions that matter left to you. In plain words, with no models or settings to learn.</p>
        </div>
        <ul className="lg:col-span-6 lg:col-start-7">
          {IN_CONTROL.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-4 border-t border-orq-night-muted/25 py-6 last:border-b">
              <Icon className="mt-1 size-5 shrink-0 text-orq-sage" aria-hidden="true" />
              <div className="space-y-1.5">
                <h3 className="orq-display text-2xl">{title}</h3>
                <p className="text-base text-orq-night-muted">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Closer() {
  return (
    <section aria-labelledby="orq-closer" className="orq-page mx-auto px-4 py-16 md:px-6 lg:px-10 lg:py-24">
      <div className="flex flex-col items-start gap-6 border-t border-orq-ink pt-12">
        <h2 id="orq-closer" className="orq-display text-5xl text-orq-ink sm:text-6xl">Start with <em>a sentence.</em></h2>
        <p className="max-w-lg text-lg text-orq-ink-muted">Say what you want in your own words. You'll see the plan and the estimate before anything is spent.</p>
        <button type="button" onClick={scrollToComposer} className="orq-focus inline-flex min-h-11 items-center gap-2 rounded-full bg-orq-accent px-6 text-sm font-medium text-orq-accent-foreground hover:bg-orq-accent/90">
          Write your request <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

export function OrqestraHome() {
  const { companyId: selectedCompanyId } = useWorkspace();
  const location = useLocation();
  const fromLocation = useMemo(() => seedFromLocation(location.state), [location.state]);
  const [picked, setPicked] = useState<RequestComposerSeed | null>(null);
  const seed = picked ?? fromLocation;

  return (
    <OrqestraFrame title="Home" layout="wide">
      {selectedCompanyId ? (
        <>
          <Hero companyId={selectedCompanyId} seed={seed} />
          <PlatformIntro />
          <HowItWorks />
          <WhatYouCanAsk onPick={(prompt) => { setPicked({ prompt }); scrollToComposer(); }} />
          <InControl />
          <Closer />
        </>
      ) : null}
    </OrqestraFrame>
  );
}
