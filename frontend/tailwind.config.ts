import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#0A0B14", 900: "#0A0B14", 850: "#0E1019", 800: "#11131F", 750: "#151829", 700: "#1B1F33", 600: "#252A42" },
        line: { DEFAULT: "rgba(148,155,200,0.12)", soft: "rgba(148,155,200,0.07)", strong: "rgba(148,155,200,0.22)" },
        fg: { DEFAULT: "#E8E9F3", muted: "#9A9CB8", subtle: "#6B6E8C" },
        iris: { 300: "#B8A9FF", 400: "#9F8CFF", 500: "#7C5CFF", 600: "#6A47F5", 700: "#5534D6" },
        orchid: { 400: "#D48BFF", 500: "#C26BFF" },
        sky: { 400: "#38BDF8" },
        mint: { 400: "#34D399", 500: "#10B981" },
        amber: { 400: "#F5B841" },
        coral: { 400: "#FB7185", 500: "#F43F5E" },
        peach: { 400: "#FB923C" },
      },
      fontFamily: {
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      fontSize: { "2xs": ["0.6875rem", { lineHeight: "1rem" }] },
      boxShadow: {
        panel: "0 1px 0 rgba(255,255,255,0.03) inset, 0 12px 32px -18px rgba(0,0,0,0.7)",
        glow: "0 8px 30px -10px rgba(124,92,255,0.55)",
      },
      backgroundImage: {
        "brand-gradient": "linear-gradient(135deg, #7C5CFF 0%, #A35BFF 55%, #C26BFF 100%)",
      },
      keyframes: {
        "draw-in": { from: { opacity: "0", transform: "translateY(4px)" }, to: { opacity: "1", transform: "none" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
      },
      animation: { "draw-in": "draw-in 360ms cubic-bezier(.2,.7,.2,1) both", shimmer: "shimmer 1.6s infinite" },
    },
  },
  plugins: [],
};

export default config;
