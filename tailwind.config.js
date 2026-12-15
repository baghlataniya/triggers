/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Niva Reference Color Palette
        'near-black': '#0A0909',
        'surface-bg': '#0A0909',
        'surface-secondary': '#121111',
        'surface-card': '#191716',
        'surface-elevated': '#221F1E',
        'surface-hover': '#262220',
        'border-charcoal': '#302A28',
        'border-subtle': '#24201E',
        'border-accent': 'rgba(234, 183, 164, 0.25)',
        'text-warm-white': '#F5F0ED',
        'text-muted-gray': '#A49B97',
        'text-dim': '#6A625E',
        'accent-peach': '#EAB7A4',
        'accent-peach-light': '#F4C9B8',
        'accent-peach-dark': '#C99480',
        'status-success': '#5BA878',
        'status-warning': '#D99B43',
        'status-error': '#C85A5A',

        // Compatibility aliases with previous code
        pearl: '#0A0909',
        'soft-white': '#F5F0ED',
        'soft-grey': '#191716',
        'silver-border': '#302A28',
        'metallic-grey': '#A49B97',
        'primary-text': '#F5F0ED',
        'secondary-text': '#A49B97',
        'primary-btn': '#EAB7A4',
        brand: {
          50: '#221F1E',
          100: '#2A2523',
          200: '#302A28',
          300: '#4D4441',
          400: '#756863',
          500: '#A49B97',
          600: '#C99480',
          700: '#DFA38E',
          800: '#EAB7A4',
          900: '#F5F0ED',
        }
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'sans-serif'],
        mono: ['"Space Grotesk"', 'monospace', 'Courier New'],
      },
      boxShadow: {
        'soft': '0 2px 10px -2px rgba(0, 0, 0, 0.4), 0 1px 3px -1px rgba(0, 0, 0, 0.3)',
        'card': '0 4px 20px -2px rgba(0, 0, 0, 0.5), 0 2px 6px -1px rgba(0, 0, 0, 0.3)',
        'card-hover': '0 16px 36px -4px rgba(0, 0, 0, 0.7), 0 6px 16px -2px rgba(234, 183, 164, 0.05)',
        'glass': '0 8px 32px 0 rgba(0, 0, 0, 0.6)',
        'modal': '0 24px 64px -12px rgba(0, 0, 0, 0.85), 0 0 1px 1px rgba(234, 183, 164, 0.15)',
        'peach-glow': '0 0 25px -4px rgba(234, 183, 164, 0.35)',
        'peach-glow-subtle': '0 0 16px -3px rgba(234, 183, 164, 0.15)',
      },
      backgroundImage: {
        'radial-ambient': 'radial-gradient(circle at 50% 0%, rgba(234, 183, 164, 0.08) 0%, rgba(10, 9, 9, 0) 70%)',
        'radial-peach-orb': 'radial-gradient(circle at 60% 40%, rgba(234, 183, 164, 0.18) 0%, rgba(234, 183, 164, 0.03) 50%, transparent 75%)',
        'card-gradient': 'linear-gradient(145deg, rgba(25, 23, 22, 0.9) 0%, rgba(18, 17, 17, 0.95) 100%)',
      }
    },
  },
  plugins: [],
}
