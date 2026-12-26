import "./globals.css";
import { UiEffects } from "./components/UiEffects";

export const metadata = {
  title: "ProjectPulse",
  description: "Project health monitoring dashboard for client and delivery teams.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className="h-full antialiased">
      <body className="min-h-full bg-slate-100 text-slate-900">
        <UiEffects />
        {children}
      </body>
    </html>
  );
}
