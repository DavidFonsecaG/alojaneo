/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  // Compile `hover:` to `@media (hover:hover)` so hover styles never stick after
  // a tap on touch devices.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Inter Variable"',
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          '"Segoe UI"',
          "Roboto",
          "Helvetica",
          "Arial",
          "sans-serif",
        ],
        // Brand wordmark only (Nunito ExtraBold), matching the logo.
        brand: ['"Nunito"', '"Inter Variable"', "ui-sans-serif", "sans-serif"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        // Soft, layered elevation for cards/panels — a quiet lift off the
        // canvas rather than a hard drop shadow, matching the active menu item.
        // `panel-hover` is for interactive tiles that rise slightly on hover.
        // Never name a shadow after a colour (`card`): Tailwind would also read
        // `shadow-card` as "shadow in the card colour" and paint it white.
        panel: "0 1px 3px 0 rgb(16 24 40 / 0.10), 0 1px 2px -1px rgb(16 24 40 / 0.10)",
        "panel-hover":
          "0 18px 36px -10px rgb(16 24 40 / 0.22), 0 8px 16px -8px rgb(16 24 40 / 0.14)",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        // Bottom-sheet entrance (mobile dialogs) — rises from the bottom edge.
        "sheet-up": {
          from: { transform: "translateY(100%)" },
          to: { transform: "translateY(0)" },
        },
        // Dashboard housekeeping bar — segments grow from the left on load.
        "grow-x": {
          from: { transform: "scaleX(0)" },
          to: { transform: "scaleX(1)" },
        },
      },
      animation: {
        "fade-in": "fade-in 0.25s ease-out",
        "fade-up": "fade-in 0.5s cubic-bezier(0.2,0.7,0.3,1) both",
        "sheet-up": "sheet-up 0.3s cubic-bezier(0.32, 0.72, 0, 1)",
        "grow-x": "grow-x 0.7s cubic-bezier(0.2,0.7,0.3,1) both",
      },
    },
  },
  plugins: [],
};
