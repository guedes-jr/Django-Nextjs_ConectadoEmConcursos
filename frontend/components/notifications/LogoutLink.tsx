"use client";

import type { ComponentPropsWithoutRef } from "react";
import { endDay } from "@/lib/day";
import { detachPush } from "@/lib/push";

export function LogoutLink({ href, ...props }: ComponentPropsWithoutRef<"a"> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        endDay();
        const leave = () => window.location.assign(href);
        void Promise.race([detachPush(), new Promise((resolve) => window.setTimeout(resolve, 2500))]).then(leave, leave);
      }}
    />
  );
}
