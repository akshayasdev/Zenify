import { createContext, useEffect, useState } from "react";

/* CREATE CONTEXT */
const ThemeContext = createContext(null);
const THEME_KEY = "theme";

const THEME_OPTIONS = [
  {
    id: "dark",
    label: "Midnight",
    description: "Classic deep blue"
  },
  {
    id: "zen",
    label: "Zen Forest",
    description: "Calm green tones"
  },
  {
    id: "sunset",
    label: "Sunset",
    description: "Warm dusk palette"
  },
  {
    id: "ocean",
    label: "Ocean",
    description: "Cool aqua shades"
  },
  {
    id: "rose",
    label: "Rose Night",
    description: "Muted berry contrast"
  }
];

const isValidTheme = (value) => THEME_OPTIONS.some((option) => option.id === value);
const getThemeById = (value) => THEME_OPTIONS.find((option) => option.id === value) || THEME_OPTIONS[0];
const getInitialTheme = () => {
  const savedTheme = String(localStorage.getItem(THEME_KEY) || "").trim();
  return isValidTheme(savedTheme) ? savedTheme : "dark";
};

/* PROVIDER */
const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    const themeIds = THEME_OPTIONS.map((option) => option.id);
    document.body.classList.remove(...themeIds);
    document.body.classList.add(theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const setThemeById = (nextThemeId) => {
    setTheme(isValidTheme(nextThemeId) ? nextThemeId : "dark");
  };

  const cycleTheme = () => {
    setTheme((currentTheme) => {
      const currentIndex = THEME_OPTIONS.findIndex((option) => option.id === currentTheme);
      const safeIndex = currentIndex === -1 ? 0 : currentIndex;
      const nextIndex = (safeIndex + 1) % THEME_OPTIONS.length;
      return THEME_OPTIONS[nextIndex].id;
    });
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme: setThemeById,
        toggleTheme: cycleTheme,
        cycleTheme,
        themes: THEME_OPTIONS,
        activeTheme: getThemeById(theme)
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

/* EXPORTS (IMPORTANT) */
export { ThemeContext, ThemeProvider };
