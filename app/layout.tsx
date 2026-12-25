import "./globals.css";
import Link from "next/link";

export const metadata = {
  title: "Twiggy Genie",
  description: "Order food by talking to any AI assistant over MCP.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <Link href="/" className="brand">Twiggy Genie</Link>
          <nav>
            <Link href="/chat">Chat</Link>
            <Link href="/profile">Profile</Link>
            <Link href="/login">Log in</Link>
            <Link href="/signup" className="pill">Sign up</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
