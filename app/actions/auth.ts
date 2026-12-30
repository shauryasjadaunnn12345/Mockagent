"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  SIGNUP_CONVERSION_COOKIE_NAME,
  SIGNUP_INTENT_COOKIE_NAME,
} from "@/lib/conversion-attribution";

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

async function signInWithProvider(
  provider: "google" | "github",
  formData: FormData
) {
  const intent = formData.get("intent") === "signup" ? "signup" : "login";
  const cookieStore = await cookies();
  cookieStore.delete(SIGNUP_CONVERSION_COOKIE_NAME);
  if (intent === "signup") {
    cookieStore.set(SIGNUP_INTENT_COOKIE_NAME, Date.now().toString(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 15 * 60,
    });
  } else {
    cookieStore.delete(SIGNUP_INTENT_COOKIE_NAME);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: new URL("/auth/callback", appUrl).toString(),
    },
  });

  if (error || !data.url) {
    const loginUrl = new URL("/login", appUrl);
    if (intent === "signup") loginUrl.searchParams.set("intent", "signup");
    loginUrl.searchParams.set(
      "error",
      error?.message ?? `${provider} sign-in failed.`
    );
    redirect(`${loginUrl.pathname}${loginUrl.search}`);
  }
  redirect(data.url);
}

export async function signInWithGitHub(formData: FormData) {
  return signInWithProvider("github", formData);
}

export async function signInWithGoogle(formData: FormData) {
  return signInWithProvider("google", formData);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
