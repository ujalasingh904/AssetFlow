"use client";

import { LoaderCircle } from "lucide-react";

import { onIdTokenChanged, type Auth, type User } from "@firebase/auth";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Workspace } from "./workspace";
import { authentication, errorText, getPendingRequests, subscribeToRequests } from "./lib";
import { Brand, SignIn } from "./sign-in";

function RequestActivity() {
  const pending = useSyncExternalStore(subscribeToRequests, getPendingRequests, () => 0);
  const [visible, setVisible] = useState(false);
  const active = pending > 0;

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 250);
    return () => window.clearTimeout(timer);
  }, [active]);

  if (!active || !visible) return null;
  const dialog = document.querySelector("dialog[open]");
  return createPortal(
    <div className="inline-loading" role="status" style={{
      position: "fixed", right: 16, bottom: 16, zIndex: 20, pointerEvents: "none",
      padding: "8px 12px", borderRadius: 10, background: "#102826", color: "#fff",
    }}>
      <LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Working…
    </div>,
    dialog ?? document.body,
  );
}

export default function Page() {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [verified, setVerified] = useState(false);
  const [ready, setReady] = useState(false);
  const [configError, setConfigError] = useState("");
  useEffect(() => {
    try {
      const instance = authentication();
      setAuth(instance);
      return onIdTokenChanged(instance, session => {
        setUser(session);
        setVerified(Boolean(session?.emailVerified));
        setReady(true);
      }, error => { setConfigError(errorText(error)); setReady(true); });
    } catch (error) {
      setConfigError(errorText(error));
      setReady(true);
    }
  }, []);
  if (!ready) return <main className="boot"><Brand /><p className="inline-loading" role="status"><LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Loading workspace…</p></main>;
  if (!auth || !user || !verified) {
    return <SignIn auth={auth} user={user} onVerified={() => setVerified(true)} configError={configError} />;
  }
  return <><Workspace key={user.uid} auth={auth} user={user} /><RequestActivity /></>;
}
