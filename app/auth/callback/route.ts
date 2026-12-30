import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import {
  isNewSignupFromIntent,
  SIGNUP_CONVERSION_COOKIE_NAME,
  SIGNUP_INTENT_COOKIE_NAME,
} from "@/lib/conversion-attribution";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const authError = searchParams.get("error_description") ?? searchParams.get("error");
  const cookieStore = await cookies();
  const signupIntentStartedAt =
    cookieStore.get(SIGNUP_INTENT_COOKIE_NAME)?.value ?? null;

  const redirectWithError = (message: string) => {
    cookieStore.delete(SIGNUP_INTENT_COOKIE_NAME);
    cookieStore.delete(SIGNUP_CONVERSION_COOKIE_NAME);
    const loginUrl = new URL("/login", origin);
    if (signupIntentStartedAt) loginUrl.searchParams.set("intent", "signup");
    loginUrl.searchParams.set("error", message);
    return NextResponse.redirect(loginUrl);
  };

  if (authError) {
    return redirectWithError(authError);
  }

  let isNewSignup = false;
  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return redirectWithError(error.message);
    }
    isNewSignup = isNewSignupFromIntent(
      data.user?.created_at,
      signupIntentStartedAt
    );
  }

  cookieStore.delete(SIGNUP_INTENT_COOKIE_NAME);
  cookieStore.delete(SIGNUP_CONVERSION_COOKIE_NAME);
  const dashboardUrl = new URL("/dashboard", origin);
  if (isNewSignup) {
    const conversionId = randomUUID();
    cookieStore.set(SIGNUP_CONVERSION_COOKIE_NAME, conversionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 5 * 60,
    });
    dashboardUrl.searchParams.set("conversion", "signup");
  }
  return NextResponse.redirect(dashboardUrl);
}
