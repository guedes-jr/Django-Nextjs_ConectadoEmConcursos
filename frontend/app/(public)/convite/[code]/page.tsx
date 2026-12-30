import type { Metadata } from "next";

import { PublicPage } from "@/components/public/PublicPage";
import { InviteCard } from "@/components/referrals/InviteCard";

export const metadata: Metadata = { title: "Você recebeu um convite", description: "Crie sua conta grátis e estude para concursos.", robots: { index: false, follow: false } };

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  return <PublicPage><InviteCard code={(await params).code} /></PublicPage>;
}
