"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    email: "", password: "", diet: "veg", allergens: "", city: "Bengaluru", address: "", budget: 500,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const allergens = form.allergens.split(",").map((a) => a.trim()).filter(Boolean);
      const res = await fetch("/api/auth/signup", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, budget: Number(form.budget), allergens }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Signup failed");
      router.push("/chat");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card narrow">
      <h2>Create your account</h2>
      <p>Your diet, allergies and city are used by every cart and order check.</p>
      <form onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input id="email" type="email" required value={form.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" />
        <label htmlFor="password">Password (8+ characters)</label>
        <input id="password" type="password" required minLength={8} value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" />
        <label htmlFor="city">City</label>
        <select id="city" value={form.city} onChange={(e) => set("city", e.target.value)}>
          {CITIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <label htmlFor="diet">Diet</label>
        <select id="diet" value={form.diet} onChange={(e) => set("diet", e.target.value)}>
          <option value="veg">Vegetarian</option>
          <option value="jain">Jain</option>
          <option value="eggetarian">Eggetarian</option>
          <option value="nonveg">Non-vegetarian</option>
        </select>
        <label htmlFor="allergens">Allergens (comma separated, e.g. peanut, dairy)</label>
        <input id="allergens" value={form.allergens} onChange={(e) => set("allergens", e.target.value)} placeholder="peanut, dairy" />
        <label htmlFor="address">Delivery address</label>
        <input id="address" value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="Flat 4, MG Road" />
        <label htmlFor="budget">Default budget (Rs)</label>
        <input id="budget" type="number" min={1} max={100000} value={form.budget} onChange={(e) => set("budget", Number(e.target.value))} />
        {error && <div className="error">{error}</div>}
        <div style={{ marginTop: 16 }}>
          <button className="btn" disabled={busy} type="submit">{busy ? "Creating..." : "Sign up"}</button>
        </div>
      </form>
      <div className="auth-links">Already have an account? <Link href="/login">Log in</Link></div>
    </div>
  );
}
