import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, supabaseConfig } from "./config";
import {
  postLoginPath,
  staffHomePath,
  staffPathRedirect,
} from "@/lib/access-control";
import { safeReturnPath } from "@/lib/inventory/validation";

export async function updateSession(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-frutalize-path", request.nextUrl.pathname);
  let response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  if (!isSupabaseConfigured()) {
    if (
      request.nextUrl.pathname === "/" ||
      [
        "/dashboard",
        "/terminal",
        "/gestao",
        "/portal",
        "/suporte/relatar",
      ].some((path) => request.nextUrl.pathname.startsWith(path))
    )
      return NextResponse.redirect(new URL("/login", request.url));
    return response;
  }
  const { url, key } = supabaseConfig();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({
          request: { headers: requestHeaders },
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([key, value]) => {
          response.headers.set(key, value);
        });
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const authenticated = Boolean(data?.claims);
  const path = request.nextUrl.pathname;

  const protectedPath = [
    "/dashboard",
    "/terminal",
    "/gestao",
    "/portal",
    "/suporte/relatar",
  ].some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  if (!authenticated && (path === "/" || protectedPath)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (protectedPath) url.searchParams.set("retorno", safeReturnPath(path));
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    redirect.headers.set("Cache-Control", "private, no-store");
    return redirect;
  }

  if (authenticated && protectedPath) {
    const { data: member } = await supabase
      .from("staff_members")
      .select("active, role, onboarding_completed_at")
      .eq("user_id", data!.claims!.sub)
      .maybeSingle();
    const destination =
      member?.active && !member.onboarding_completed_at
        ? "/primeiro-acesso"
        : path === "/portal" && member?.active && member.role === "admin"
          ? "/dashboard"
          : member?.active
            ? staffPathRedirect(member.role, path)
            : null;
    if (destination) {
      const redirect = NextResponse.redirect(new URL(destination, request.url));
      response.cookies
        .getAll()
        .forEach((cookie) => redirect.cookies.set(cookie));
      redirect.headers.set("Cache-Control", "private, no-store");
      return redirect;
    }
  }

  if (authenticated && (path === "/login" || path === "/")) {
    const { data: member } = await supabase
      .from("staff_members")
      .select("role, active, onboarding_completed_at")
      .eq("user_id", data!.claims!.sub)
      .maybeSingle();
    const url = request.nextUrl.clone();
    const requested = request.nextUrl.searchParams.get("retorno");
    url.pathname =
      member?.active && !member.onboarding_completed_at
        ? "/primeiro-acesso"
        : requested
          ? postLoginPath(member?.role, safeReturnPath(requested))
          : member?.active
            ? staffHomePath(member.role)
            : "/portal";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    redirect.headers.set("Cache-Control", "private, no-store");
    return redirect;
  }

  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
