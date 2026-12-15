import { useEffect, useRef, useState } from "react";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { accountConfigured, getSupabaseClient } from "./supabase-client";
import { plannerField, plannerLabel, plannerPrimary, plannerSecondary } from "./planner-ui";

function authErrorMessage(error, action) {
  if (isAuthRetryableFetchError(error) || error instanceof TypeError || error.code === "request_timeout") {
    return "Couldn’t reach the sign-in service. Check your connection and try again.";
  }
  if (error.status === 429 || ["over_email_send_rate_limit", "over_request_rate_limit"].includes(error.code)) {
    return "Too many attempts. Wait a moment before trying again.";
  }
  if (action === "send") return "Couldn’t send a sign-in link. Check your email address and try again.";
  return "Couldn’t sign out. Try again.";
}

export default function Account({ stagingCloud = false }) {
  const dialog = useRef(null);
  const [signedInEmail, setSignedInEmail] = useState(null);
  const [checking, setChecking] = useState(accountConfigured);
  const [email, setEmail] = useState("");
  const [linkRequest, setLinkRequest] = useState(null);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (window.location.hash === "#sign-in") {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      dialog.current.showModal();
    }

    const client = getSupabaseClient();
    if (!client) return;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setSignedInEmail(session?.user?.email ?? null);
      setChecking(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  async function perform(action, request, onSuccess) {
    if (pending) return;
    setPending(action);
    setError("");
    setNotice("");
    try {
      const { error: failure } = await request(getSupabaseClient().auth);
      if (failure) throw failure;
      onSuccess();
    } catch (failure) {
      setError(authErrorMessage(failure, action));
    } finally {
      setPending("");
    }
  }

  function sendLink(address, shouldCreateUser) {
    return perform("send", (auth) => auth.signInWithOtp({
      email: address,
      options: {
        shouldCreateUser,
        emailRedirectTo: new URL("/auth/callback", window.location.origin).href,
      },
    }), () => {
      setLinkRequest({ address, shouldCreateUser });
      setNotice("Check your email and open the latest link in this browser.");
    });
  }

  function changeEmail() {
    setLinkRequest(null);
    setError("");
    setNotice("");
  }

  function continueWithoutAccount() {
    changeEmail();
    setEmail("");
    dialog.current.close();
  }

  return (
    <>
      <button
        type="button"
        className={plannerSecondary}
        aria-haspopup="dialog"
        onClick={() => dialog.current.showModal()}
      >
        {signedInEmail ? "Account" : "Sign in"}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="account-title"
        className="dashboard-panel fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto p-5 text-slate-100 sm:p-6 backdrop:bg-slate-950/80"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="account-title" className="text-lg font-semibold">DayFlow account</h2>
          <button type="button" className={plannerSecondary} onClick={() => dialog.current.close()}>Close</button>
        </div>
        <p className="mt-2 text-sm text-slate-300">{stagingCloud ? "Signing in is optional. Records saved in your account sync across devices." : "Signing in is optional. Your DayFlow records stay in this browser."}</p>
        {!accountConfigured ? (
          <p role="status" className="mt-4 text-sm text-slate-300">Sign-in is unavailable. You can keep using DayFlow on this device.</p>
        ) : checking ? (
          <p role="status" className="mt-4 text-sm text-slate-300">Checking sign-in status…</p>
        ) : signedInEmail ? (
          <div className="mt-4 space-y-3">
            <p role="status" className="text-sm wrap-anywhere">Signed in as <strong>{signedInEmail}</strong></p>
            <button
              type="button"
              disabled={Boolean(pending)}
              className={plannerSecondary}
              onClick={() => perform("sign-out", (auth) => auth.signOut({ scope: "local" }), () => {
                setNotice("Signed out.");
              })}
            >
              {pending === "sign-out" ? "Signing out…" : "Sign out"}
            </button>
          </div>
        ) : linkRequest ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-slate-300 wrap-anywhere">Sign-in link requested for <strong>{linkRequest.address}</strong>.</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(pending)}
                className={plannerSecondary}
                onClick={() => sendLink(linkRequest.address, linkRequest.shouldCreateUser)}
              >
                {pending === "send" ? "Sending…" : "Send a new link"}
              </button>
              <button type="button" disabled={Boolean(pending)} className={plannerSecondary} onClick={changeEmail}>Change email</button>
            </div>
          </div>
        ) : (
          <form onSubmit={(event) => {
            event.preventDefault();
            sendLink(email.trim(), event.nativeEvent.submitter?.value === "create");
          }} className="mt-4 space-y-3">
            <label className={plannerLabel}>
              Email address
              <input
                type="email" required autoComplete="email" className={plannerField}
                value={email} onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" value="sign-in" disabled={Boolean(pending)} className={plannerPrimary}>Sign in</button>
              <button type="submit" value="create" disabled={Boolean(pending)} className={plannerSecondary}>Create an account</button>
            </div>
            {pending === "send" && <p role="status" className="text-sm text-slate-300">Sending sign-in link…</p>}
          </form>
        )}
        {!signedInEmail && (
          <button type="button" className={plannerSecondary + " mt-4"} disabled={Boolean(pending)} onClick={continueWithoutAccount}>
            Continue without an account
          </button>
        )}
        {notice && <p role="status" className="mt-3 text-sm text-teal-300">{notice}</p>}
        {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
      </dialog>
    </>
  );
}
