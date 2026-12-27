import { useEffect, useState } from "react";

function savedTheme(): string | null {
  try { return localStorage.getItem("fieldnotes.theme"); } catch { return null; }
}

export function TopBar() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme ?? "light");
  const [online, setOnline] = useState<boolean | null>(null);
  const other = theme === "dark" ? "light" : "dark";

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = theme === "dark" ? "#181d1a" : "#ffffff";
  }, [theme]);

  useEffect(() => {
    const system = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => { if (!savedTheme()) setTheme(system.matches ? "dark" : "light"); };
    system.addEventListener("change", follow);
    return () => system.removeEventListener("change", follow);
  }, []);

  useEffect(() => {
    const check = () => fetch("/health").then((response) => setOnline(response.ok), () => setOnline(false));
    void check();
    const timer = setInterval(check, 30000);
    return () => clearInterval(timer);
  }, []);

  const toggle = () => {
    setTheme(other);
    try { localStorage.setItem("fieldnotes.theme", other); } catch { /* applies until reload */ }
  };

  return (
    <header className="topbar">
      <a className="wordmark" href="#/" aria-label="Fieldnotes home"><span className="mark">fieldnotes</span></a>
      <div className="topbar-tools">
        <span className="service-state" data-state={online === null ? "checking" : online ? "online" : "offline"} role="status">
          {online === null ? "Connecting" : online ? "Connected" : "Server offline"}
        </span>
        <button className="icon-button" type="button" aria-label={`Switch to ${other} mode`} onClick={toggle}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            {theme === "dark"
              ? <><circle cx="10" cy="10" r="3.4" /><path d="M10 2v1.8M10 16.2V18M2 10h1.8M16.2 10H18M4.3 4.3l1.3 1.3M14.4 14.4l1.3 1.3M4.3 15.7l1.3-1.3M14.4 5.6l1.3-1.3" /></>
              : <path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z" />}
          </svg>
        </button>
      </div>
    </header>
  );
}
