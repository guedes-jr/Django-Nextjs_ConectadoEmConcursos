import type { Metadata } from "next";
import { Suspense } from "react";
import SubscriptionPage from "@/components/subscription/SubscriptionPage";

export const metadata: Metadata = { title: "Minha assinatura" };

export default function Page() {
  return <Suspense><SubscriptionPage /></Suspense>;
}
