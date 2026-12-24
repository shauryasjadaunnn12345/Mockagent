import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const authError = searchParams.get("error_description") ?? searchParams.get("error");

  const redirectWithError = (message: string) => {
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(message)}`);
  };

  if (authError) {
    return redirectWithError(authError);
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return redirectWithError(error.message);
    }
  }

  return NextResponse.redirect(`${origin}/dashboard`);
}
