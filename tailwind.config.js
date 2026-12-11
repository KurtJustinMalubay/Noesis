/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-ui)"],
        serif: ["var(--font-lesson)"],
        mono: ["var(--font-mono)"],
      },
    },
  },
  plugins: [],
};