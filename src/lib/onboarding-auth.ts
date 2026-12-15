import type { AuthError, UserAttributes } from "@supabase/supabase-js";
import type { OnboardingProfile } from "./onboarding";

type OnboardingAuth = {
  updateUser(attributes: UserAttributes): Promise<{ error: AuthError | null }>;
};

export async function savePendingOnboardingAuth(
  auth: OnboardingAuth,
  password: string,
  data: OnboardingProfile & { display_name: string },
) {
  const result = await auth.updateUser({ password, data });
  // Auth compared the password with this session's own account. The profile
  // was not written on that response, so submit it without changing the login.
  if (result.error?.code === "same_password") {
    return auth.updateUser({ data });
  }
  return result;
}
