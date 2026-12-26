const colors = require('tailwindcss/colors');

// The editor, admin and dialogs were built on slate + indigo/violet. Rather than rewrite
// hundreds of classes, those names are mapped onto the Ember look: slate is warm stone
// (matches the #0B0908 backdrop), indigo/sky the coral brand, violet/purple/fuchsia the
// brand pink, cyan the caption yellow.
const coral = {
  50: '#FFF4EE', 100: '#FFE6D9', 200: '#FFCAB0', 300: '#FFA57D', 400: '#FF8655', 500: '#FF6B35',
  600: '#F0521C', 700: '#C73E12', 800: '#9E3314', 900: '#7F2D14', 950: '#451407',
};
const pink = {
  50: '#FFF1F5', 100: '#FFE4EC', 200: '#FFCCDB', 300: '#FFA3BD', 400: '#FF6D97', 500: '#FF3377',
  600: '#ED1663', 700: '#C80B52', 800: '#A70D4A', 900: '#8E1044', 950: '#500322',
};

// old cyan accent (progress, active word) becomes the caption yellow
const gold = {
  50: '#FFFBEB', 100: '#FFF4CC', 200: '#FFE999', 300: '#FFDC6B', 400: '#FFD148', 500: '#F5B91F',
  600: '#D99A0B', 700: '#B4760A', 800: '#925C0F', 900: '#784C10', 950: '#452804',
};

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class'],
  // Scan all of src/ so classes in any folder (app/, features/, components/, ...) are generated
  content: ['./src/**/*.{js,jsx,mdx}'],
  theme: {
    extend: {
      colors: {
        slate: colors.stone,
        indigo: coral,
        sky: coral,
        violet: pink,
        purple: pink,
        fuchsia: pink,
        cyan: gold,
        background: '#0B0908',
        foreground: '#F8FAFC',
        card: '#1C1917',
        'card-foreground': '#F8FAFC',
        popover: '#1C1917',
        'popover-foreground': '#F8FAFC',
        primary: {
          DEFAULT: '#FF6B35',
          foreground: '#FFFFFF',
          hover: '#F0521C',
        },
        secondary: {
          DEFAULT: '#292524',
          foreground: '#F1F5F9',
        },
        muted: {
          DEFAULT: '#292524',
          foreground: '#A8A29E',
        },
        accent: {
          DEFAULT: '#FF3377',
          foreground: '#0F172A',
        },
        destructive: {
          DEFAULT: '#EF4444',
          foreground: '#FFFFFF',
        },
        border: '#292524',
        input: '#292524',
        ring: '#FF6B35',
        // Framity "Ember" brand. Values live in globals.css (:root) so the theme changes in one place.
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          pink: 'rgb(var(--brand-pink) / <alpha-value>)',
          amber: 'rgb(var(--brand-amber) / <alpha-value>)',
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
        },
        ink: '#0B0908', // warm near-black page background
        // Apple system colours (dark appearance)
        ios: {
          blue: '#0A84FF',
          green: '#30D158',
          orange: '#FF9F0A',
          red: '#FF453A',
          purple: '#BF5AF2',
          teal: '#64D2FF',
          yellow: '#FFD60A',
        },
      },
      keyframes: {
        marquee: { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-50%)' } },
        // features page: a second picture that comes and goes over the first, and a frame that changes its shape
        reveal: { '0%, 35%, 100%': { opacity: '0' }, '45%, 90%': { opacity: '1' } },
        reframe: { '0%, 25%, 100%': { width: '31.6%' }, '33%, 58%': { width: '56%' }, '66%, 92%': { width: '100%' } },
        floaty: { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
      },
      animation: {
        marquee: 'marquee 38s linear infinite',
        reveal: 'reveal 7s ease-in-out infinite',
        reframe: 'reframe 8s cubic-bezier(0.32, 0.72, 0, 1) infinite',
        floaty: 'floaty 6s ease-in-out infinite',
      },
      transitionTimingFunction: {
        apple: 'cubic-bezier(0.32, 0.72, 0, 1)',
      },
      fontFamily: {
        // San Francisco on Apple devices, Inter everywhere else
        apple: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"SF Pro Display"', 'var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['var(--font-inter)', 'Inter', 'system-ui', 'sans-serif'],
        montserrat: ['Montserrat', 'sans-serif'],
        poppins: ['Poppins', 'sans-serif'],
        anton: ['Anton', 'sans-serif'],
        bebas: ['"Bebas Neue"', 'sans-serif'],
        bangers: ['Bangers', 'cursive'],
        hindi: ['"Noto Sans Devanagari"', 'Hind', 'sans-serif'],
      },
      borderRadius: {
        lg: '0.75rem',
        md: '0.5rem',
        sm: '0.25rem',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};
