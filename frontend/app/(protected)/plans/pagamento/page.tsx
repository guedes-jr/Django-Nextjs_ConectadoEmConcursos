import { Suspense } from "react";
import CheckoutPage from "@/components/plans/CheckoutPage";

export const metadata = { title: "Pagamento" };

export default function Page() {
  return <Suspense><CheckoutPage /></Suspense>;
}
