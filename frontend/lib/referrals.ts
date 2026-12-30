import { http } from "@/lib/http";

export type InviteTerms = { enabled: boolean; plan: string; days: number; questions_required: number; days_required: number };
export type MyReferrals = { enabled: false } | (InviteTerms & {
  enabled: true; code: string; monthly_limit: number; rewarded: number;
  invited: { name: string; created_at: string; status: "studying" | "qualified" | "rewarded" }[];
});
export type ReferralSettings = {
  enabled: boolean; plan: string; reward_days: number; questions_required: number; days_required: number; monthly_limit: number;
  totals: { invited: number; qualified: number; rewarded: number }; plans: { slug: string; name: string }[];
};

/** "10 questões em 2 dias diferentes" */
export function studyGoal({ questions_required, days_required }: InviteTerms) {
  const questions = `${questions_required} ${questions_required === 1 ? "questão" : "questões"}`;
  return days_required === 1 ? questions : `${questions} em ${days_required} dias diferentes`;
}

const KEY = "cq_invite";
const SETTINGS = "/api/backoffice/settings/referrals/";

export const getMyReferrals = async () => (await http.get<MyReferrals>("/api/referrals/")).data;
export const getInvite = async (code: string) => (await http.get<InviteTerms>(`/api/referrals/invite/${encodeURIComponent(code)}/`)).data;
export const getReferralSettings = async () => (await http.get<ReferralSettings>(SETTINGS)).data;
export const saveReferralSettings = async (data: Omit<ReferralSettings, "totals" | "plans">) => (await http.put<ReferralSettings>(SETTINGS, data)).data;

/** The code waits in the browser, so it also survives a Google sign-up. */
export function rememberInvite(code: string) {
  try { localStorage.setItem(KEY, code); } catch { /* Without storage the account is still created, only without the bonus. */ }
}

export async function claimInvite() {
  const code = localStorage.getItem(KEY);
  if (!code) return;
  await http.post("/api/referrals/claim/", { code });
  localStorage.removeItem(KEY);
}
