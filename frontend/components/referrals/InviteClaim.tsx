"use client";

import { useEffect } from "react";
import { claimInvite } from "@/lib/referrals";

/** Liga a conta recém-criada a quem convidou. */
export function InviteClaim() {
  useEffect(() => { claimInvite().catch(() => { /* Tenta de novo na próxima página. */ }); }, []);
  return null;
}
