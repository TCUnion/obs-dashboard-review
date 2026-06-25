import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Twitch-inspired dark palette
        bg: "#0E0E10",
        card: "#18181B",
        border: "#2A2A2E",
        accent: "#9146FF",
        "accent-dim": "#6441A5",
        muted: "#ADADB8",
        surface: "#1F1F23",
      },
      gridTemplateColumns: {
        "12": "repeat(12, minmax(0, 1fr))",
      },
      fontFamily: {
        sans: [
          "Inter",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
} satisfies Config;
