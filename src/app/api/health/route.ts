import { NextResponse } from "next/server";

const healthCacheMs = 10_000;
let cachedHealth:
  | {
      expiresAt: number;
      body: { app: "ok"; supabase: "ok" | "unavailable" | "not_configured" };
      status: number;
    }
  | undefined;

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    return NextResponse.json(
      { app: "ok", supabase: "not_configured" },
      { status: 503 },
    );
  }

  if (cachedHealth && cachedHealth.expiresAt > Date.now()) {
    return NextResponse.json(cachedHealth.body, {
      status: cachedHealth.status,
    });
  }

  try {
    const response = await fetch(`${url}/auth/v1/health`, {
      headers: { apikey: key },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    const body = {
      app: "ok" as const,
      supabase: response.ok ? ("ok" as const) : ("unavailable" as const),
    };
    const status = response.ok ? 200 : 503;
    cachedHealth = { expiresAt: Date.now() + healthCacheMs, body, status };
    return NextResponse.json(body, { status });
  } catch {
    const body = { app: "ok" as const, supabase: "unavailable" as const };
    cachedHealth = {
      expiresAt: Date.now() + healthCacheMs,
      body,
      status: 503,
    };
    return NextResponse.json(body, { status: 503 });
  }
}
