import "server-only";
import { firstAccessInviteUrl, type InviteOtpType } from "@/lib/invite-share";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

export function inviteAppOrigin() {
  const base = process.env.APP_ORIGIN;
  if (!base || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base)) return null;
  return base;
}

export async function issueStaffInviteLink(
  provider: AdminClient,
  input: {
    email: string;
    displayName: string;
    existingUserId?: string;
    allowConfirmedPending?: boolean;
  },
): Promise<
  | {
      error: "origin" | "generate" | "mismatch";
      cause?: { message?: string; code?: string; status?: number } | null;
    }
  | {
      userId: string;
      inviteLink: string;
      tokenHash: string;
      otpType: InviteOtpType;
    }
> {
  const base = inviteAppOrigin();
  if (!base) return { error: "origin" };
  const options = {
    redirectTo: `${base}/auth/confirm`,
    data: { display_name: input.displayName },
  };

  let otpType: InviteOtpType = "invite";
  let generated = await provider.auth.admin.generateLink({
    type: "invite",
    email: input.email,
    options,
  });

  if (
    (generated.error ||
      !generated.data.user ||
      !generated.data.properties?.hashed_token) &&
    input.allowConfirmedPending &&
    input.existingUserId
  ) {
    const existing = await provider.auth.admin.getUserById(
      input.existingUserId,
    );
    if (existing.data.user?.email_confirmed_at) {
      generated = await provider.auth.admin.generateLink({
        type: "magiclink",
        email: input.email,
        options,
      });
      otpType = "magiclink";
    }
  }

  const tokenHash = generated.data.properties?.hashed_token;
  const userId = generated.data.user?.id;
  if (generated.error || !userId || !tokenHash)
    return { error: "generate", cause: generated.error };
  if (input.existingUserId && userId !== input.existingUserId)
    return { error: "mismatch" };

  return {
    userId,
    tokenHash,
    otpType,
    inviteLink: firstAccessInviteUrl(base, tokenHash, otpType),
  };
}
