/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      screens: {
        shell: "760px",
      },
      fontFamily: {
        sans: ["var(--font-ui)"],
        serif: ["var(--font-lesson)"],
        mono: ["var(--font-mono)"],
      },
    },
  },
  plugins: [],
};