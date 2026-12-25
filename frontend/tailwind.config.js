/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Be Vietnam Pro"', 'system-ui', 'sans-serif'],
      },
      colors: {
        navy: {
          950: '#040914',
          900: '#071124',
          800: '#0c1c38',
          700: '#132a52',
        },
        gold: {
          100: '#fff4cc',
          200: '#f5df93',
          300: '#e8c563',
          400: '#d4a63f',
          500: '#b38326',
          600: '#7e5917',
        },
        stoneplate: {
          700: '#495a6b',
          800: '#314152',
          900: '#1f2c3a',
        },
      },
      keyframes: {
        hitPop: {
          '0%': { transform: 'scale(0.45)', opacity: '0' },
          '65%': { transform: 'scale(1.18)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        smokeFloat: {
          '0%, 100%': { transform: 'translateY(0) scale(1)', opacity: '0.7' },
          '50%': { transform: 'translateY(-3px) scale(1.08)', opacity: '0.95' },
        },
        sunkReveal: {
          '0%': { transform: 'scale(1.15)', opacity: '0', filter: 'brightness(2)' },
          '40%': { transform: 'scale(0.97)', opacity: '1', filter: 'brightness(1.2)' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
      },
      animation: {
        'hit-pop': 'hitPop 0.25s ease-out forwards',
        'smoke-float': 'smokeFloat 2.2s ease-in-out infinite',
        'sunk-reveal': 'sunkReveal 0.55s ease-out forwards',
      },
    },
  },
  plugins: [],
};
