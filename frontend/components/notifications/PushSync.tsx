"use client";

import { useEffect } from "react";
import { getPushState } from "@/lib/push";

/** Mantém o aparelho ligado à conta em uso, inclusive depois de sair e entrar de novo. */
export function PushSync() {
  useEffect(() => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    getPushState().catch(() => { /* Tenta de novo na próxima visita. */ });
  }, []);
  return null;
}
