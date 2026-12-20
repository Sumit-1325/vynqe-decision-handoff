import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Toaster } from 'sonner';
import { Button } from '@/components/ui/button';

type Theme = 'light' | 'dark';
const ThemeContext = createContext<{ theme: Theme; toggle: () => void } | null>(null);

function initialTheme(): Theme {
  try {
    const value = localStorage.getItem('theme');
    if (value === 'light' || value === 'dark') return value;
  } catch {
    /* Storage may be disabled. */
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(initialTheme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('theme', theme);
    } catch {
      /* Keep this session's selection. */
    }
  }, [theme]);
  function toggle() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }
  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
      <Toaster theme={theme} richColors />
    </ThemeContext.Provider>
  );
}

export function ThemeToggle() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('Missing theme provider');
  const dark = context.theme === 'dark';
  return (
    <Button
      variant="icon"
      aria-label={dark ? 'Use light theme' : 'Use dark theme'}
      onClick={context.toggle}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}
