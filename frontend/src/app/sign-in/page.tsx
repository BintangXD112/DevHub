import { Github } from "lucide-react";
import { Panel } from "@/components/ui";

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <div className="mx-auto flex min-h-[80vh] max-w-md flex-col justify-center">
    <Panel className="p-6 sm:p-8">
      <h1 className="text-xl font-semibold">Sign in to DevHub</h1>
      <p className="mt-2 text-sm leading-6 text-muted">Connect GitHub to import repositories and track project activity.</p>
      {error === "github" && <p role="alert" className="mt-3 text-sm text-red-300">GitHub sign-in could not be completed. Please try again.</p>}
      <a href="/api/v1/auth/github" className="mt-6 flex items-center justify-center gap-2 rounded-md bg-blue-500 px-3 py-2 text-sm font-medium text-white hover:bg-blue-600">
        <Github size={16} /> Continue with GitHub
      </a>
    </Panel>
  </div>;
}
