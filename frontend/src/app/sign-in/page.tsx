import { ArrowRight, Github } from "lucide-react";
import { BrandMark, buttonStyles } from "@/components/ui";

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <div className="grid min-h-dvh lg:grid-cols-[minmax(340px,.85fr)_1.15fr]">
    <section className="flex flex-col px-6 py-7 sm:px-12 lg:px-[12%]">
      <div className="flex items-center gap-3 text-xl font-bold tracking-tight"><BrandMark />DevHub</div>
      <div className="my-auto max-w-sm py-18">
        <h1 className="text-[clamp(2.25rem,6vw,3.65rem)] leading-[1.04] font-bold tracking-[-.065em]">Sign in to DevHub</h1>
        <p className="mt-5 max-w-[33ch] text-base leading-7 text-muted">Bring your GitHub projects, deployments, and reusable code into one workspace.</p>
        {error === "github" && <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">GitHub sign-in couldn’t be completed. Please try again.</p>}
        <a href="/api/v1/auth/github" className={buttonStyles("primary", "default", "mt-7 min-h-12 w-full justify-start px-4")}>
          <Github size={19} aria-hidden="true" /> Continue with GitHub <ArrowRight className="ml-auto" size={18} aria-hidden="true" />
        </a>
      </div>
    </section>
    <div aria-hidden="true" className="workspace-hero relative hidden overflow-hidden lg:block">
      <span className="orbital-art !right-[9%] !w-[min(66vw,690px)]" />
      <div className="absolute inset-0 grid place-items-center">
        <BrandMark className="size-26 rounded-[28px] border border-white/50 bg-[#bbabff] shadow-[0_0_90px_#b295fc9e] [&_svg]:size-12" />
      </div>
    </div>
  </div>;
}
