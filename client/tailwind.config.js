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
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          900: '#1e3a8a',
        },
      },
      boxShadow: {
        'surface-3d':
          '0 1px 2px rgba(15,23,42,0.05), 0 4px 12px -4px rgba(15,23,42,0.06)',
        'surface-3d-dark':
          '0 1px 2px rgba(0,0,0,0.3), 0 4px 12px -4px rgba(0,0,0,0.4)',
        'surface-3d-hover':
          '0 2px 6px rgba(15,23,42,0.08), 0 8px 18px -6px rgba(15,23,42,0.10)',
        'btn-3d-primary':
          'inset 0 1px 0 0 rgba(255,255,255,0.22), 0 1px 2px rgba(15,23,42,0.22)',
        'btn-3d-danger':
          'inset 0 1px 0 0 rgba(255,255,255,0.20), 0 1px 2px rgba(15,23,42,0.22)',
        'inset-recessed':
          'inset 0 1px 2px rgba(15,23,42,0.05)',
      },
    },
  },
  plugins: [],
}
