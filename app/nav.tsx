"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

type NavUser = { email: string | null } | null;

// Header navigation. It checks the cookie session and shows Log in / Sign up,
// or the account email and a Log out button.
export default function Nav() {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<NavUser | undefined>(undefined);

  useEffect(() => {
    let live = true;
    fetch("/api/me")
      .then(async (res) => {
        if (!live) return;
        if (!res.ok) { setUser(null); return; }
        const data = await res.json().catch(() => null);
        setUser(data?.user ?? null);
      })
      .catch(() => { if (live) setUser(null); });
    return () => { live = false; };
  }, [pathname]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    router.push("/login");
    router.refresh();
  }

  return (
    <nav>
      <Link href="/chat">Chat</Link>
      <Link href="/profile">Profile</Link>
      {user ? (
        <>
          <span className="nav-user" title={user.email ?? "Signed in"}>{user.email ?? "Signed in"}</span>
          <button className="btn secondary small" type="button" onClick={logout}>Log out</button>
        </>
      ) : (
        <>
          <Link href="/login">Log in</Link>
          <Link href="/signup" className="pill">Sign up</Link>
        </>
      )}
    </nav>
  );
}
