/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      fontFamily: {
        // Body: Inter. Display/wordmark: Nunito ExtraBold — rounded and warm,
        // matching the Alojaneo logo and the hospitality of small coastal hotels.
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
        display: ['"Nunito"', '"Inter Variable"', "ui-sans-serif", "sans-serif"],
      },
      colors: {
        // Alojaneo brand: navy ink + roof blue, over cool paper. No warm cream.
        ink: {
          DEFAULT: "#15233F",
          soft: "#1C3157",
          deep: "#101B30",
        },
        blue: {
          DEFAULT: "#2F7BF5",
          600: "#1E63D8",
          700: "#1A54BA",
        },
        sky: "#EAF1FE",
        paper: "#F6F8FC",
        slate: {
          DEFAULT: "#51607A",
          600: "#415071",
        },
      },
      maxWidth: { content: "72rem" },
      boxShadow: {
        card: "0 1px 2px 0 rgb(21 35 63 / 0.04), 0 8px 24px -8px rgb(21 35 63 / 0.12)",
        lift: "0 24px 60px -20px rgb(21 35 63 / 0.35)",
      },
      keyframes: {
        "rise-in": {
          from: { opacity: "0", transform: "translateY(14px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        // One orchestrated entrance, used only on the hero (see index.css for the
        // reduced-motion guard).
        "rise-in": "rise-in 0.7s cubic-bezier(0.23,1,0.32,1) both",
      },
    },
  },
  plugins: [],
};
