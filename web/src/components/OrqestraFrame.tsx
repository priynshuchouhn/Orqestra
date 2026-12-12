import { CreditBalance } from "./CreditBalance";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { useEffect, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Compass, FolderOpen, Home, LogOut, MessageSquare, Settings, Sparkles, Users, Zap } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { Button } from "@paperclipai/ui-kit/button";
import { authApi } from "../api/auth";
import { instanceSettingsApi } from "../api/instanceSettings";
import { useWorkspace } from "../context/WorkspaceContext";
import { queryKeys } from "../lib/queryKeys";
import { cn } from "../lib/utils";
import { EmptyState } from "./EmptyState";
import { PageSkeleton } from "./PageSkeleton";

export const ORQESTRA_NAV = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/chat", label: "Chat", icon: MessageSquare, end: false },
  { to: "/work", label: "My Work", icon: FolderOpen, end: false },
  { to: "/automations", label: "Automations", icon: Zap, end: false },
  { to: "/discover", label: "Discover", icon: Compass, end: false },
  { to: "/team", label: "Team", icon: Users, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
] as const;

/** Whether this Orqestra is turned on: it needs Missions and its own flag. */
export function useOrqestraEnabled() {
  const query = useQuery({
    queryKey: queryKeys.instance.experimentalSettings,
    queryFn: () => instanceSettingsApi.getExperimental(),
  });
  return {
    loading: query.isLoading,
    enabled: query.data?.enableMissions === true && query.data?.enableOrqestraHome === true,
  };
}

/** Signs out, clears every cached answer, and returns to sign-in. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => authApi.signOut(),
    onSettled: () => {
      queryClient.clear();
      navigate("/sign-in", { replace: true });
    },
  });
}

/** The Orqestra wordmark: serif, with the "estra" in italic. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <NavLink to="/" aria-label="Orqestra home" className={cn("orq-focus orq-display rounded-md text-2xl leading-none text-orq-ink", className)}>
      Orq<em>estra</em>
    </NavLink>
  );
}

function OrqestraNav() {
  return (
    <nav aria-label="Orqestra">
      <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 lg:gap-2">
        {ORQESTRA_NAV.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) => cn(
                "orq-focus inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3 text-sm transition-colors",
                isActive
                  ? "bg-orq-ink text-orq-surface"
                  : "text-orq-ink-muted hover:bg-orq-stone hover:text-orq-ink",
              )}
            >
              <item.icon className="hidden size-4 sm:block" aria-hidden="true" />
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function TopBar() {
  const { user } = useWorkspace();
  const signOut = useSignOut();
  return (
    <header className="flex min-h-16 items-center justify-between gap-2 sm:gap-4">
      <div className="flex min-w-0 items-center gap-2 sm:gap-4">
        <Wordmark />
        <span className="hidden h-6 w-px bg-orq-border sm:block" aria-hidden="true" />
        <WorkspaceSwitcher />
      </div>
      {/* On a phone the controls on the right keep their size; the workspace name gives way. */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <CreditBalance />
        <span className="hidden max-w-48 truncate text-sm text-orq-ink-muted md:block">{user.name || user.email}</span>
        <Button variant="ghost" className="min-h-11 min-w-11 px-2 sm:px-3" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
          <LogOut aria-hidden="true" />
          {/* Icon only on a phone; the name stays for screen readers. */}
          <span className="sr-only sm:not-sr-only">Sign out</span>
        </Button>
      </div>
    </header>
  );
}

/** Whether Orqestra is on; renders the right body for each case. */
function useFrameBody(title: string, children: ReactNode): ReactNode {
  const { enabled, loading } = useOrqestraEnabled();
  useEffect(() => {
    document.title = title === "Home" ? "Orqestra" : `${title} · Orqestra`;
  }, [title]);
  if (loading) return <PageSkeleton variant="detail" />;
  if (!enabled) {
    return <EmptyState icon={Sparkles} message="Orqestra isn't turned on yet. Ask your administrator to turn on Missions and Orqestra." />;
  }
  return children;
}

/**
 * The shell of every Orqestra page.
 * - `page`: the masthead and navigation over one page width (most pages).
 * - `wide`: the same masthead, with full-width sections below it (Home).
 * - `app`: no masthead; the page brings its own sidebar (a request's conversation).
 */
export function OrqestraFrame({ title, children, layout = "page" }: { title: string; children: ReactNode; layout?: "page" | "wide" | "app" }) {
  const body = useFrameBody(title, children);
  const ready = body === children;

  if (layout === "app" && ready) {
    return <div className="orq-surface h-dvh overflow-hidden">{body}</div>;
  }

  const masthead = (
    <div className="orq-page mx-auto w-full px-4 md:px-6 lg:px-10">
      <TopBar />
      <OrqestraNav />
    </div>
  );

  if (layout === "wide" && ready) {
    return (
      <div className="orq-surface min-h-dvh">
        <div className="sticky top-0 z-30 border-b border-orq-border bg-orq-surface/90 pb-2 backdrop-blur">{masthead}</div>
        <main>{body}</main>
      </div>
    );
  }

  return (
    <div className="orq-surface min-h-dvh">
      <div className="sticky top-0 z-30 border-b border-orq-border bg-orq-surface/90 pb-2 backdrop-blur">{masthead}</div>
      <main className="orq-page mx-auto w-full px-4 pb-20 pt-10 sm:pt-14 md:px-6 lg:px-10">{body}</main>
    </div>
  );
}

/** A page heading in the display recipe, with an optional kicker and a line under it. */
export function OrqestraHeading({ title, lede, action, kicker }: { title: string; lede?: ReactNode; action?: ReactNode; kicker?: string }) {
  return (
    <header className="mb-10 flex flex-wrap items-end justify-between gap-4 border-b border-orq-ink pb-6">
      <div className="space-y-3">
        {kicker ? <p className="orq-kicker">{kicker}</p> : null}
        <h1 className="orq-display text-4xl text-orq-ink sm:text-5xl">{title}</h1>
        {lede ? <p className="orq-reading text-base text-orq-ink-muted sm:text-lg">{lede}</p> : null}
      </div>
      {action}
    </header>
  );
}
