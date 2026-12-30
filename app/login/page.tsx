import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { signInWithGitHub, signInWithGoogle } from "@/app/actions/auth";
import { SignupInitiationTracker } from "@/app/ConversionTracking";

export const metadata: Metadata = {
  title: "Sign in to MockAgent",
  alternates: {
    canonical: "/login",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; intent?: string }>;
}) {
  const { error, intent } = await searchParams;
  const isSignupIntent = intent === "signup";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <SignupInitiationTracker enabled={isSignupIntent} />
      <Link href="/" className="mb-6 text-sm font-medium text-slate-500 transition hover:text-slate-900">
        ← Back to MockAgent
      </Link>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-center text-xl font-bold text-slate-900">
            {isSignupIntent ? "Start your free workspace" : "Welcome to MockAgent"}
          </CardTitle>
          <p className="text-center text-sm text-slate-500">
            {isSignupIntent
              ? "Choose Google or GitHub to create your account. Returning users can also sign in."
              : "Sign in or create an account with Google or GitHub."}
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <p className="rounded-md bg-red-50 p-2 text-sm text-red-600">
              {error}
            </p>
          )}
          <form
            action={signInWithGoogle}
            data-signup-provider={isSignupIntent ? "google" : undefined}
          >
            <input type="hidden" name="intent" value={isSignupIntent ? "signup" : "login"} />
            <Button type="submit" variant="outline" className="w-full">
              Continue with Google
            </Button>
          </form>

          <form
            action={signInWithGitHub}
            data-signup-provider={isSignupIntent ? "github" : undefined}
          >
            <input type="hidden" name="intent" value={isSignupIntent ? "signup" : "login"} />
            <Button type="submit" variant="outline" className="w-full">
              Continue with GitHub
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
