import "./globals.css";
import Link from "next/link";
import Nav from "./nav.tsx";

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
          <Nav />
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
