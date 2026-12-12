"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, Boxes, ChevronLeft, Command, Code2, LayoutDashboard, Menu, Search, Settings2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { SearchPalette } from "./search-palette";

const nav = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: Boxes },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/snippets", label: "Snippets", icon: Code2 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setCollapsed(localStorage.getItem("devhub-sidebar-collapsed") === "true"), 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setSearchOpen(true); } }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  useEffect(() => { const openSearch = () => setSearchOpen(true); window.addEventListener("devhub:search", openSearch); return () => window.removeEventListener("devhub:search", openSearch); }, []);
  const toggleCollapsed = () => setCollapsed(current => { const next = !current; localStorage.setItem("devhub-sidebar-collapsed", String(next)); return next; });
  const sidebar = <aside className={cn("flex h-full flex-col border-r border-border bg-[#101318] transition-[width] duration-200", collapsed ? "w-[68px]" : "w-[224px]")}>
    <div className="flex h-14 items-center gap-3 border-b border-border px-4"><div className="grid size-7 shrink-0 place-items-center rounded-md bg-blue-500 text-xs font-bold text-white">D</div>{!collapsed && <span className="text-sm font-semibold tracking-tight">DevHub</span>}<button aria-label="Close navigation" className="ml-auto rounded p-1 text-muted md:hidden" onClick={() => setMobileOpen(false)}><X size={17}/></button></div>
    <div className="px-3 pt-5"><p className={cn("mb-2 px-2 text-[10px] font-semibold uppercase tracking-[.14em] text-faint", collapsed && "sr-only")}>Workspace</p><nav aria-label="Main navigation" className="space-y-1">{nav.map(({ href, label, icon: Icon }) => { const active = href === "/" ? pathname === "/" : pathname.startsWith(href); return <Link key={href} href={href} onClick={() => setMobileOpen(false)} aria-current={active ? "page" : undefined} aria-label={collapsed ? label : undefined} className={cn("flex h-9 items-center gap-3 rounded-md px-2.5 text-[13px] transition-colors", active ? "bg-blue-500/10 text-blue-300" : "text-muted hover:bg-elevated hover:text-foreground", collapsed && "justify-center px-0")}><Icon size={17} strokeWidth={1.8}/>{!collapsed && label}{active && !collapsed && <span className="ml-auto size-1.5 rounded-full bg-blue-400"/>}</Link>; })}</nav></div>
    <div className="mt-auto border-t border-border p-3"><Link href="/settings" title={collapsed ? "Settings" : undefined} className={cn("flex h-9 items-center gap-3 rounded-md px-2.5 text-[13px] text-muted hover:bg-elevated hover:text-foreground", collapsed && "justify-center px-0")}><Settings2 size={17} strokeWidth={1.8}/>{!collapsed && "Settings"}</Link><button aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="mt-1 hidden h-8 w-full items-center justify-center rounded text-faint hover:bg-elevated hover:text-foreground md:flex" onClick={toggleCollapsed}><ChevronLeft size={16} className={cn("transition-transform", collapsed && "rotate-180")}/>{!collapsed && <span className="ml-2 text-xs">Collapse</span>}</button></div>
  </aside>;
  if (pathname === "/sign-in") return <main className="min-h-screen bg-canvas px-4 text-foreground">{children}</main>;
  return <div className="min-h-screen bg-canvas text-foreground"><div className="flex min-h-screen"><div className="sticky top-0 hidden h-screen md:block">{sidebar}</div><div className="min-w-0 flex-1"><header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-canvas/95 px-4 backdrop-blur md:px-7"><button aria-label="Open navigation" className="-ml-1 rounded p-2 text-muted hover:bg-elevated md:hidden" onClick={() => setMobileOpen(true)}><Menu size={18}/></button><div className="hidden text-xs text-faint sm:block">Workspace <span className="px-1.5">/</span><span className="text-muted">{pathname === "/" ? "Overview" : pathname.split("/").filter(Boolean).at(-1)?.replace(/-/g, " ")}</span></div><button onClick={() => setSearchOpen(true)} className="ml-auto flex h-8 w-full max-w-[260px] items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-left text-xs text-faint hover:border-[#454c59] hover:text-muted"><Search size={14}/><span className="flex-1">Search anything...</span><kbd className="inline-flex items-center gap-0.5 rounded border border-border px-1.5 py-0.5 font-mono text-[10px]"><Command size={10}/>K</kbd></button><Link href="/settings" aria-label="Account and settings" className="grid size-8 place-items-center rounded-full border border-border bg-elevated text-xs font-medium text-muted hover:text-foreground">D</Link></header><main className="mx-auto w-full max-w-[1440px] px-4 py-7 md:px-7 md:py-8">{children}</main></div></div>{mobileOpen && <div className="fixed inset-0 z-50 md:hidden"><button className="absolute inset-0 bg-black/60" aria-label="Close navigation" onClick={() => setMobileOpen(false)}/><div className="relative h-full w-[270px]">{sidebar}</div></div>}<SearchPalette open={searchOpen} onOpenChange={setSearchOpen}/></div>;
}
