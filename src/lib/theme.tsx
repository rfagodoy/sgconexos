import { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (t: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === "undefined") return "light";
    return (localStorage.getItem("sg-theme") as Theme) ?? "light";
  });

  useEffect(() => {
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(theme);
  }, [theme]);

  // Tema trocado em outra janela do sistema — numa aba de trabalho (1.4.19),
  // é a janela principal. O evento `storage` só chega às OUTRAS janelas.
  useEffect(() => {
    const aoMudar = (evento: StorageEvent) => {
      if (evento.key === "sg-theme" && (evento.newValue === "light" || evento.newValue === "dark"))
        setThemeState(evento.newValue);
    };
    window.addEventListener("storage", aoMudar);
    return () => window.removeEventListener("storage", aoMudar);
  }, []);

  const setTheme = (tema: Theme) => {
    setThemeState(tema);
    localStorage.setItem("sg-theme", tema);
  };

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

/** Script inline para injetar no <head> — evita flash de tema errado na recarga. */
export const THEME_SCRIPT = `(function(){var t=localStorage.getItem('sg-theme')||'light';document.documentElement.classList.add(t==='dark'?'dark':'light');})();`;
