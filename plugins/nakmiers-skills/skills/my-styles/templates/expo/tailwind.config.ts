import nativewindPreset from 'nativewind/preset'
import { Config } from 'tailwindcss'
import tailwindcssAnimate from 'tailwindcss-animate'

const config: Config = {
  darkMode: 'class',
  content: ['./src/app/**/*.{ts,tsx}', './src/components/**/*.{ts,tsx}'],
  presets: [nativewindPreset],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Montserrat', 'sans-serif'],
        body: ['Source Sans Pro', 'sans-serif'],
      },
      spacing: {
        21: '21px',
        '21/2': '10.5px',
      },
      colors: {
        background: '#eae8e0',
        primary: '#fbff7a',
        'dark-primary': '#facc15',
        secondary: '#2c2b1e',
        light: '#ffffff',
        dark: '#525252',
        'light-gray': '#dcded6',
        'dark-gray': '#aaaaa0',
      },
    },
    screens: {
      sm: '640px',
      md: '768px',
      lg: '1024px',
      xl: '1280px',
      '2xl': '1536px',
    },
  },
  future: {
    hoverOnlyWhenSupported: true,
  },
  safelist: [
    'bg-emerald-950',
    'bg-rose-900',
    'bg-yellow-950',
    'bg-violet-950',
    'bg-sky-950',
    'bg-indigo-950',
    'text-emerald-500',
    'text-rose-500',
    'text-yellow-500',
    'text-violet-500',
    'text-sky-500',
    'text-indigo-500',
    'border-emerald-500',
    'border-rose-500',
    'border-yellow-500',
    'border-violet-500',
    'border-sky-500',
    'border-indigo-500',
    'bg-emerald-500',
    'bg-rose-500',
    'bg-yellow-500',
    'bg-violet-500',
    'bg-sky-500',
    'bg-indigo-500',
  ],
  plugins: [tailwindcssAnimate],
}

export default config
