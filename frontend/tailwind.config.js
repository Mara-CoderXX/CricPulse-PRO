/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["Rajdhani", "Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      colors: {
        stadium: {
          950: "#040712",
          900: "#080E21",
          800: "#0F172A",
          700: "#17233E",
        },
        electric: {
          blue: "#00D4FF",
          purple: "#7C3AED",
          violet: "#A855F7",
        },
        gold: {
          400: "#FACC15",
          500: "#F59E0B",
        },
      },
      boxShadow: {
        "glow-blue": "0 0 28px rgba(0, 212, 255, 0.28)",
        "glow-purple": "0 0 28px rgba(124, 58, 237, 0.30)",
        "glow-gold": "0 0 36px rgba(250, 204, 21, 0.38)",
      },
      animation: {
        "pulse-slow": "pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [],
};
