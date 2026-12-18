"use client";

import { SessionProvider } from "next-auth/react";
import { AuthPromptProvider } from "@/context/AuthPromptContext";

/** The session is fetched by the browser: the root layout reads nothing from the request, so public pages stay cacheable. */
export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <AuthPromptProvider>{children}</AuthPromptProvider>
    </SessionProvider>
  );
}
