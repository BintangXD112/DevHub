"use client";

import { Activity, ChevronRight, CodeXml, FolderGit2, LayoutGrid, Search, Settings2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { User } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { SearchPalette } from "./search-palette";
import { BrandMark } from "./ui";

const navigation = [
  { href: "/", name: "Overview", icon: LayoutGrid },
  { href: "/projects", name: "Projects", icon: FolderGit2 },
  { href: "/activity", name: "Activity", icon: Activity },
  { href: "/snippets", name: "Snippets", icon: CodeXml },
  { href: "/settings", name: "Settings", icon: Settings2 },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const signedOut = pathname === "/sign-in";
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<User>();
  const searchButton = useRef<HTMLButtonElement>(null);
  const section = navigation.find(({ href }) => href === "/" ? pathname === "/" : pathname.startsWith(href)) ?? navigation[0];
  const openSearch = useCallback(() => setOpen(true), []);

  useEffect(() => {
    if (signedOut) return;
    let active = true;
    void api.me().then(account => { if (active) setUser(account); }).catch(() => {});
    return () => { active = false; };
  }, [signedOut]);

  useEffect(() => {
    if (signedOut) return;
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openSearch();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSearch, signedOut]);

  if (signedOut) return <main>{children}</main>;
  const initials = (user?.name || user?.email || "D").trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();

  return <div className="min-h-screen lg:pl-[230px]">
    <a href="#main-content" className="sr-only rounded-lg bg-accent px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[90]">Skip to content</a>
    <aside className="workspace-sidebar fixed inset-y-0 left-0 z-40 hidden w-[230px] flex-col px-4 lg:flex">
      <Link href="/" className="mx-2 flex h-[82px] items-center gap-3 rounded-sm text-white">
        <BrandMark /><span className="text-xl font-bold tracking-[-.055em]">DevHub</span>
      </Link>
      <nav aria-label="Main navigation" className="mt-5 grid gap-1.5">
        {navigation.map(({ href, name, icon: Icon }) => <Link key={href} href={href} aria-current={section.href === href ? "page" : undefined}
          className={cn("group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors", section.href === href ? "bg-[#36305c] text-[#f2ebff]" : "text-[#c0c3da] hover:bg-white/8 hover:text-white")}>
          <Icon size={18} aria-hidden="true" className={section.href === href ? "text-[#c3afff]" : undefined} />
          {name}{section.href === href && <span aria-hidden="true" className="ml-auto size-1.5 rounded-full bg-[#b7a7fd]" />}
        </Link>)}
      </nav>
      <Link href="/settings" className="mb-4 mt-auto flex min-h-14 items-center gap-3 rounded-xl border border-white/10 px-3 py-2 hover:bg-white/8">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#3e365f] text-xs font-semibold text-[#e5dbff]">{initials}</span>
        <span className="min-w-0 flex-1 truncate text-sm">{user?.name || "Account"}</span><ChevronRight size={15} aria-hidden="true" />
      </Link>
    </aside>
    <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-border bg-white/95 px-4 backdrop-blur sm:px-7 lg:px-9">
      <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight lg:hidden"><BrandMark className="size-8" /> DevHub</Link>
      <div className="hidden items-center gap-2 text-sm text-muted lg:flex">
        <span>Workspace</span><ChevronRight size={14} aria-hidden="true" /><span className="font-semibold text-foreground">{section.name}</span>
      </div>
      <button ref={searchButton} type="button" onClick={openSearch} aria-haspopup="dialog"
        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-canvas px-3 text-sm text-muted hover:bg-elevated sm:min-w-56">
        <Search size={17} aria-hidden="true" /><span>Search<span className="hidden sm:inline"> workspace</span></span>
        <kbd className="ml-auto hidden rounded-md border border-border bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold leading-none sm:inline">Ctrl K</kbd>
      </button>
    </header>
    <main id="main-content" tabIndex={-1} className="workspace-main mx-auto w-full max-w-[1490px] px-4 pb-25 pt-6 outline-none sm:px-7 sm:pt-8 lg:px-9 lg:pb-10">
      {children}
    </main>
    <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-white px-1 pt-1 pb-[max(.25rem,env(safe-area-inset-bottom))] lg:hidden">
      {navigation.map(({ href, name, icon: Icon }) => <Link href={href} key={href} aria-current={href === section.href ? "page" : undefined}
        className={cn("mx-0.5 flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-semibold", href === section.href ? "bg-[#edeaff] text-accent" : "text-muted hover:bg-canvas")}>
        <Icon size={18} aria-hidden="true" />{name}
      </Link>)}
    </nav>
    <SearchPalette open={open} onOpenChange={value => { setOpen(value); if (!value) requestAnimationFrame(() => searchButton.current?.focus()); }} />
  </div>;
}
