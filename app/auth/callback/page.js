"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { plannerPrimary, plannerSecondary } from "../../planner-ui";
import { getSupabaseClient } from "../../supabase-client";

const invalidLink = "This sign-in link is invalid, expired, or already used. Request a new link.";

async function finishSignIn() {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));

  // Remove one-time credentials from history before any network request.
  window.history.replaceState(window.history.state, "", url.pathname);

  if (["error", "error_code", "error_description"].some((key) => url.searchParams.has(key) || fragment.has(key))) {
    return invalidLink;
  }

  const code = url.searchParams.get("code");
  if (!code) return invalidLink;

  const client = getSupabaseClient();
  if (!client) return "Sign-in is unavailable. You can keep using DayFlow without an account.";

  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error?.code === "pkce_code_verifier_not_found" || error?.code === "bad_code_verifier") {
    return "This link may already have been used or opened on a different browser or DayFlow address. Request a new link here.";
  }
  if (isAuthRetryableFetchError(error)) {
    return "Couldn’t reach the sign-in service. Check your connection and request a new link.";
  }
  return data.session ? "" : invalidLink;
}

export default function AuthCallback() {
  const request = useRef(null);
  const [error, setError] = useState("");

  useEffect(() => {
    // Share the exchange if React runs the effect again.
    request.current ??= finishSignIn();
    let active = true;

    request.current.then((message) => {
      if (!active) return;
      if (message) setError(message);
      else window.location.replace("/");
    }).catch(() => {
      if (active) setError("Couldn’t finish signing in. Request a new link.");
    });

    return () => { active = false; };
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-4 py-6">
      <section aria-labelledby="auth-callback-title" className="dashboard-panel w-full space-y-4 p-5 sm:p-6">
        <h1 id="auth-callback-title" className="text-xl font-semibold">DayFlow account</h1>
        {error ? (
          <>
            <p role="alert" className="text-sm text-rose-300">{error}</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/#sign-in" className={plannerPrimary}>Request a new link</Link>
              <Link href="/" className={plannerSecondary}>Back to DayFlow</Link>
            </div>
          </>
        ) : <p role="status" className="text-sm text-slate-300">Finishing sign-in…</p>}
      </section>
    </main>
  );
}
