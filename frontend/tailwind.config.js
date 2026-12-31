/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // Haldi & Peacock palette. Old Tailwind families in app screens were renamed onto these.
        brand: { 50: "#E3F1EC", 100: "#CDE6DD", 200: "#9FCDBD", 300: "#6FB29D", 400: "#3F957F", 500: "#13806C", 600: "#0E6E5D", 700: "#0B5D4F", 800: "#08483D", 900: "#063A31", 950: "#042821" },
        haldi: { 50: "#FDF0D2", 100: "#FBE3A8", 200: "#F8D47A", 300: "#F5C553", 400: "#F3BB3C", 500: "#F2B32B", 600: "#D99A12", 700: "#A8730A", 800: "#7A4B00", 900: "#5C3A06", 950: "#3B2A06" },
        terra: { 50: "#FBE7DE", 100: "#F7D3C3", 200: "#F0B19A", 300: "#E8906F", 400: "#E07A50", 500: "#C95A30", 600: "#B4441C", 700: "#9A3916", 800: "#8E3412", 900: "#6B2710", 950: "#43180A" },
        indigo: { 50: "#E6EAF4", 100: "#D3DAEC", 200: "#AFBADA", 300: "#8796C2", 400: "#6274A8", 500: "#48598F", 600: "#3A4A80", 700: "#2F3E73", 800: "#26325E", 900: "#1E2749", 950: "#141A31" },
        warm: { 50: "#FBF6EC", 100: "#F5EEE0", 200: "#EADFCB", 300: "#D9CCB4", 400: "#B3A58C", 500: "#8A8072", 600: "#6B6255", 700: "#5E554A", 800: "#3D352B", 900: "#1F1A14", 950: "#14100B" },
        ink: { DEFAULT: "#1F1A14", soft: "#3D352B", muted: "#5E554A", faint: "#766C5E" },
        line: "#EADFCB",
        canvas: "#FBF6EC",
      },
      fontFamily: {
        display: ['"Baloo 2"', '"Noto Sans Devanagari"', "system-ui", "sans-serif"],
        body: ["Hind", '"Noto Sans Devanagari"', '"Noto Sans Kannada"', "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(31,26,20,0.05), 0 1px 1px rgba(31,26,20,0.03)",
        nav: "0 -4px 16px rgba(17,24,39,0.06)",
        fab: "0 10px 24px rgba(11,93,79,0.40)",
        pill: "0 8px 28px rgba(31,26,20,0.16)",
      },
      keyframes: {
        pulseRing: { "0%": { transform: "scale(0.9)", opacity: "0.6" }, "100%": { transform: "scale(1.35)", opacity: "0" } },
        wave: { "0%,100%": { transform: "scaleY(0.35)" }, "50%": { transform: "scaleY(1)" } },
        fadeUp: { "0%": { opacity: "0", transform: "translateY(6px)" }, "100%": { opacity: "1", transform: "none" } },
        shimmer: { "0%": { backgroundPosition: "-200% 0" }, "100%": { backgroundPosition: "200% 0" } },
        undoDrain: { "0%": { transform: "scaleX(1)" }, "100%": { transform: "scaleX(0)" } },
        sheetUp: { "0%": { transform: "translateY(100%)" }, "100%": { transform: "translateY(0)" } },
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
      },
      animation: {
        pulseRing: "pulseRing 1.6s ease-out infinite",
        wave: "wave 1s ease-in-out infinite",
        fadeUp: "fadeUp 180ms ease-out both",
        shimmer: "shimmer 1.4s linear infinite",
        undoDrain: "undoDrain linear both",
        sheetUp: "sheetUp 320ms cubic-bezier(0.22,1,0.36,1) both",
        fadeIn: "fadeIn 200ms ease-out both",
      },
    },
  },
  plugins: [],
};
