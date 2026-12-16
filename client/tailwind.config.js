/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        heading: ['"Plus Jakarta Sans"', '"Inter"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        brand: {
          50: '#eef2ff',
          100: '#e0e7ff',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          900: '#312e81',
        },
      },
      boxShadow: {
        'surface-3d':
          'inset 0 1px 0 0 rgba(255,255,255,0.9), 0 1px 2px rgba(15,23,42,0.05), 0 10px 24px -10px rgba(15,23,42,0.10)',
        'surface-3d-dark':
          'inset 0 1px 0 0 rgba(255,255,255,0.07), 0 2px 4px rgba(0,0,0,0.35), 0 14px 28px -12px rgba(0,0,0,0.55)',
        'surface-3d-hover':
          'inset 0 1px 0 0 rgba(255,255,255,0.95), 0 4px 10px rgba(15,23,42,0.07), 0 18px 34px -12px rgba(79,70,229,0.18)',
        'btn-3d-primary':
          'inset 0 1px 0 0 rgba(255,255,255,0.28), 0 2px 0 0 #3730a3, 0 6px 14px -4px rgba(79,70,229,0.45)',
        'btn-3d-danger':
          'inset 0 1px 0 0 rgba(255,255,255,0.25), 0 2px 0 0 #9f1239, 0 6px 14px -4px rgba(225,29,72,0.4)',
        'inset-recessed':
          'inset 0 1px 2px rgba(15,23,42,0.06), 0 1px 0 rgba(255,255,255,0.7)',
      },
    },
  },
  plugins: [],
}
