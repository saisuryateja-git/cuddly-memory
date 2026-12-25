"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type ToolEvent = { id: string; name: string; args?: unknown; result?: unknown; error?: string; status: "running" | "done" | "error" };
type Turn = { role: "user" | "assistant"; text: string; tools: ToolEvent[] };
type Cart = {
  items: { dish_id: string; name: string; qty: number; price: number; subtotal: number }[];
  total: number; item_count: number; restaurant_id: string | null; restaurant: string | null;
  open: boolean; eta_minutes: number | null;
};
type Profile = { email: string | null; diet: string; allergens: string[]; city: string; address: string | null; budget: number | null };

const SUGGESTIONS = [
  "Something spicy under 300, no peanuts",
  "Get me a jain lunch",
  "Show my cart",
  "Track my last order",
];

export default function ChatPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<unknown[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/me").then(async (res) => {
      if (res.status === 401) return router.replace("/login");
      const data = await res.json();
      setProfile(data.user);
    }).catch(() => {});
    fetch("/api/cart").then(async (res) => {
      if (res.ok) setCart(await res.json());
    }).catch(() => {});
  }, [router]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [turns]);

  function updateAssistant(fn: (turn: Turn) => Turn) {
    setTurns((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i >= 0; i--) {
        if (next[i].role === "assistant") { next[i] = fn(next[i]); break; }
      }
      return next;
    });
  }

  async function send(textArg?: string) {
    const text = (textArg ?? input).trim();
    if (!text || busy) return;
    setInput(""); setError(""); setBusy(true);
    setTurns((prev) => [...prev, { role: "user", text, tools: [] }, { role: "assistant", text: "", tools: [] }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: text, history }),
      });
      if (res.status === 401) { router.replace("/login"); return; }
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Chat failed");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handleLine = (line: string) => {
        if (!line.trim()) return;
        let ev: any;
        try { ev = JSON.parse(line); } catch { return; }
        if (ev.type === "text") {
          updateAssistant((t) => ({ ...t, text: t.text + ev.text }));
        } else if (ev.type === "tool_call") {
          updateAssistant((t) => ({ ...t, tools: [...t.tools, { id: ev.id, name: ev.name, args: ev.args, status: "running" }] }));
        } else if (ev.type === "tool_result") {
          updateAssistant((t) => ({ ...t, tools: t.tools.map((x) => x.id === ev.id ? { ...x, result: ev.result, status: "done" } : x) }));
        } else if (ev.type === "tool_error") {
          updateAssistant((t) => ({ ...t, tools: t.tools.map((x) => x.id === ev.id ? { ...x, error: ev.error, status: "error" } : x) }));
        } else if (ev.type === "cart") {
          setCart(ev.cart);
        } else if (ev.type === "error") {
          setError(ev.error || "Chat error");
        } else if (ev.type === "done") {
          if (Array.isArray(ev.history)) setHistory(ev.history);
          if (ev.cart) setCart(ev.cart);
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) handleLine(line);
      }
      if (buffer.trim()) handleLine(buffer);
    } catch (err: any) {
      setError(err.message || "Chat failed");
    } finally {
      setBusy(false);
    }
  }

  if (!profile) return <div className="card narrow">Loading chat...</div>;

  return (
    <div className="chat-layout">
      <section className="card chat-box">
        <div className="profile-row">
          <span>Diet: <b>{profile.diet}</b></span>
          <span>Allergies: <b>{profile.allergens.length ? profile.allergens.join(", ") : "none"}</b></span>
          <span>City: <b>{profile.city}</b></span>
          <Link href="/profile">Edit profile</Link>
        </div>
        <div className="chat-messages">
          {turns.length === 0 && (
            <div className="msg assistant">
              <div className="text">
                Hi! I am Genie. Tell me what you want to eat. I will check your diet, allergies and budget,
                show a preview, and wait for your yes before ordering.
              </div>
              <div className="generic-suggestions">
                {SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((turn, i) => (
            <div key={i} className={`msg ${turn.role}`}>
              {turn.role === "assistant" && turn.tools.length > 0 && (
                <div className="tools">
                  {turn.tools.map((tool) => (
                    <details key={tool.id} className={`tool ${tool.status}`}>
                      <summary>{tool.status === "running" ? "..." : tool.status === "error" ? "!" : "OK"} {tool.name}</summary>
                      <pre>{JSON.stringify(tool.args ?? {}, null, 2)}</pre>
                      {tool.result !== undefined && (
                        <pre>{JSON.stringify(tool.result, null, 2).slice(0, 1200)}</pre>
                      )}
                      {tool.error && <pre>{tool.error}</pre>}
                    </details>
                  ))}
                </div>
              )}
              {turn.text && <div className="text">{turn.text}</div>}
              {turn.role === "assistant" && busy && i === turns.length - 1 && !turn.text && (
                <div className="muted">Thinking...</div>
              )}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
        {error && <div className="error">{error}</div>}
        <form className="chat-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Genie for food..."
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
            }}
          />
          <button className="btn" disabled={busy || !input.trim()} type="submit">{busy ? "..." : "Send"}</button>
        </form>
      </section>

      <aside>
        <div className="card side-card">
          <h2>Live cart</h2>
          {!cart || cart.items.length === 0 ? (
            <p className="muted">Cart is empty.</p>
          ) : (
            <>
              <div className="muted">
                {cart.restaurant} · {cart.open ? <span className="badge">Open</span> : <span className="badge closed">Closed</span>}
                {cart.eta_minutes != null && ` · ~${cart.eta_minutes} min`}
              </div>
              <ul className="cart-items">
                {cart.items.map((item) => (
                  <li key={item.dish_id}>
                    <span>{item.qty} x {item.name}</span>
                    <span>Rs {item.subtotal}</span>
                  </li>
                ))}
              </ul>
              <div className="cart-total"><span>Total</span><span>Rs {cart.total}</span></div>
              {cart.total > 2000 && <div className="muted" style={{ marginTop: 6 }}>Above Rs 2000: two confirmations needed.</div>}
            </>
          )}
        </div>
        <div className="card side-card">
          <h2>Delivery</h2>
          <p className="muted" style={{ margin: 0 }}>{profile.address || `${profile.city} centre`}</p>
          <p className="muted" style={{ margin: "6px 0 0" }}>Default budget: Rs {profile.budget ?? "not set"}</p>
        </div>
      </aside>
    </div>
  );
}
