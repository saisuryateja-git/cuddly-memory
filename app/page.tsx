import Link from "next/link";

const STEPS = [
  { title: "Say what you want", text: "Type in Genie chat, or ask Claude Desktop, Cursor or any MCP client." },
  { title: "Genie checks in code", text: "Diet, allergies and open hours are checked by the server, not only the prompt." },
  { title: "Preview, then say yes", text: "You see items, total, address and ETA. The order waits for your clear yes." },
  { title: "Track or cancel", text: "Follow the order status, or cancel it before it leaves the restaurant." },
];

export default function Home() {
  return (
    <>
      <section className="hero">
        <h1>Order food by talking to any AI assistant</h1>
        <p>
          Twiggy Genie is an MCP server for food ordering. Connect Claude Desktop, Cursor or the
          MCP Inspector, or use the built-in Genie chat. It checks your diet, allergies and budget
          in code, shows a preview, and waits for your yes before placing an order.
        </p>
        <div className="hero-actions">
          <Link href="/signup" className="btn">Create account</Link>
          <Link href="/chat" className="btn secondary">Open Genie chat</Link>
        </div>
        <div className="generic-suggestions" style={{ justifyContent: "center" }}>
          <Link href="/login" className="chip">Already have an account? Log in</Link>
        </div>
      </section>
      <section className="steps" aria-label="How it works">
        {STEPS.map((s, i) => (
          <div className="card step" key={s.title}>
            <span className="step-n">{i + 1}</span>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </div>
        ))}
      </section>
      <section className="features">
        <div className="card">
          <h3>8 MCP tools</h3>
          <p>Search, menu, cart, preview, place, track and cancel. Typed input and output schemas, bearer token per user.</p>
        </div>
        <div className="card">
          <h3>Safety in code</h3>
          <p>Allergens and diet are checked in add, preview and place. Confirmation ids are single use and tied to the exact cart.</p>
        </div>
        <div className="card">
          <h3>Live cart chat</h3>
          <p>Genie streams replies, shows every tool call, updates the cart panel, and asks one question when your request is unclear.</p>
        </div>
      </section>
    </>
  );
}
