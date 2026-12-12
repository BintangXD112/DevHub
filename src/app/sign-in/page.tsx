"use client";

import Link from "next/link";
import { useState } from "react";
import { Github, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api/client";
import { Button, Panel } from "@/components/ui";

export default function SignInPage(){const [error,setError]=useState("");const signIn=()=>{const url=api.signInUrl("github");if(!url){setError("Sign-in is unavailable until NEXT_PUBLIC_DEVHUB_GITHUB_AUTH_URL is configured.");return}window.open(url, "_self")};return <div className="mx-auto flex min-h-[68vh] max-w-md flex-col justify-center"><Link href="/" className="mb-5 flex items-center gap-2 text-xs text-muted hover:text-foreground">← Back to workspace</Link><Panel className="p-6 sm:p-8"><div className="mb-5 grid size-9 place-items-center rounded-md bg-blue-500 text-sm font-bold">D</div><h1 className="text-xl font-semibold tracking-tight">Sign in to DevHub</h1><p className="mt-2 text-sm leading-6 text-muted">Connect your GitHub account to bring your projects, activity, and deployments into one workspace.</p><Button variant="primary" className="mt-6 w-full" onClick={signIn}><Github size={16}/> Continue with GitHub</Button>{error&&<p role="alert" className="mt-3 text-xs text-amber-300">{error}</p>}<p className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-faint"><ShieldCheck size={13}/>Authentication is handled securely by the DevHub API.</p></Panel></div>}
