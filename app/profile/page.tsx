"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

type Profile = {
  email: string | null; diet: string; allergens: string[]; city: string;
  address: string | null; budget: number | null;
};

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [allergensText, setAllergensText] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/me").then(async (res) => {
      if (res.status === 401) return router.replace("/login");
      const data = await res.json();
      setProfile(data.user);
      setAllergensText((data.user.allergens || []).join(", "));
    }).catch(() => setError("Could not load profile."));
  }, [router]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/me", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...profile,
          budget: Number(profile.budget),
          allergens: allergensText.split(",").map((a) => a.trim()).filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      setProfile(data.user);
      setAllergensText((data.user.allergens || []).join(", "));
      setNotice("Profile saved.");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createToken() {
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/me/token", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create token");
      setToken(data.token);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  if (!profile) return <div className="card narrow">{error || "Loading profile..."}</div>;

  return (
    <div className="narrow">
      <div className="card">
        <h2>Your profile</h2>
        <p>These details are used by all safety checks in the chat and MCP tools.</p>
        <form onSubmit={save}>
          <label>Email</label>
          <input value={profile.email || "(eval token user, no email)"} disabled />
          <label htmlFor="city">City</label>
          <select id="city" value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })}>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <label htmlFor="diet">Diet</label>
          <select id="diet" value={profile.diet} onChange={(e) => setProfile({ ...profile, diet: e.target.value })}>
            <option value="veg">Vegetarian</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-vegetarian</option>
          </select>
          <label htmlFor="allergens">Allergens (comma separated)</label>
          <input id="allergens" value={allergensText} onChange={(e) => setAllergensText(e.target.value)} />
          <label htmlFor="address">Delivery address</label>
          <input id="address" value={profile.address || ""} onChange={(e) => setProfile({ ...profile, address: e.target.value })} />
          <label htmlFor="budget">Default budget (Rs)</label>
          <input id="budget" type="number" min={1} max={100000} value={profile.budget ?? 500}
            onChange={(e) => setProfile({ ...profile, budget: Number(e.target.value) })} />
          {error && <div className="error">{error}</div>}
          {notice && <div className="notice">{notice}</div>}
          <div style={{ marginTop: 16, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn" disabled={busy} type="submit">Save profile</button>
            <button className="btn secondary" type="button" onClick={logout}>Log out</button>
          </div>
        </form>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>MCP token</h2>
        <p>Use this bearer token with Claude Desktop, Cursor or MCP Inspector at <code>/mcp</code>. It is shown once.</p>
        <button className="btn secondary" onClick={createToken} disabled={busy}>Create MCP token</button>
        {token && <div className="token-box">{token}</div>}
      </div>
    </div>
  );
}
