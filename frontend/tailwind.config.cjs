/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F7F4EC',
        surface: '#FFFFFF',
        ink: '#1C1917',
        muted: '#57534E',
        border: '#E5DEC9',
        brand: {
          50: '#EEF2FF',
          100: '#E0E7FF',
          500: '#4338CA',
          600: '#3730A3',
          700: '#312E81'
        },
        mypart: {
          50: '#FFFBEB',
          100: '#FEF3C7',
          300: '#FCD34D',
          500: '#D97706',
          700: '#92400E'
        }
      }
    }
  },
  plugins: []
}
