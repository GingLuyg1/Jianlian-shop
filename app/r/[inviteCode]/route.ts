import { NextRequest, NextResponse } from "next/server";

const INVITE_CODE_PATTERN = /^JL[A-Z0-9]{6,12}$/i;

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, props: { params: Promise<{ inviteCode?: string }> }) {
  const params = await props.params;
  const inviteCode = decodeURIComponent(params.inviteCode ?? "")
    .trim()
    .toUpperCase();
  const target = new URL("/register", request.url);

  const isValidInvite = INVITE_CODE_PATTERN.test(inviteCode);
  if (isValidInvite) {
    target.searchParams.set("invite", inviteCode);
  }

  const response = NextResponse.redirect(target, { status: 307 });
  if (isValidInvite) {
    response.cookies.set("jl_invite_code", inviteCode, {
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      sameSite: "lax",
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
    });
  }
  return response;
}
