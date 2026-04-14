/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Surface colors
        "surface": "#f8f9fa",
        "surface-bright": "#f8f9fa",
        "surface-dim": "#d1dce0",
        "surface-container": "#eaeff1",
        "surface-container-low": "#f1f4f6",
        "surface-container-high": "#e3e9ec",
        "surface-container-highest": "#dbe4e7",
        "surface-container-lowest": "#ffffff",
        "surface-variant": "#dbe4e7",
        "surface-tint": "#0053da",
        
        // On-surface colors
        "on-surface": "#2b3437",
        "on-surface-variant": "#586064",
        "on-background": "#2b3437",
        
        // Primary colors
        "primary": "#0053da",
        "primary-dim": "#0048c1",
        "primary-container": "#dbe1ff",
        "primary-fixed": "#dbe1ff",
        "primary-fixed-dim": "#c7d3ff",
        "on-primary": "#f8f7ff",
        "on-primary-container": "#0048bf",
        "on-primary-fixed": "#003798",
        "on-primary-fixed-variant": "#0050d4",
        "inverse-primary": "#618bff",
        
        // Secondary colors
        "secondary": "#5c5f64",
        "secondary-dim": "#505358",
        "secondary-container": "#e0e3e8",
        "secondary-fixed": "#e0e3e8",
        "secondary-fixed-dim": "#d1d5da",
        "on-secondary": "#f6f9fe",
        "on-secondary-container": "#4e5256",
        "on-secondary-fixed": "#3c4044",
        "on-secondary-fixed-variant": "#585c60",
        
        // Tertiary colors
        "tertiary": "#006d4a",
        "tertiary-dim": "#005f40",
        "tertiary-container": "#69f6b8",
        "tertiary-fixed": "#69f6b8",
        "tertiary-fixed-dim": "#58e7ab",
        "on-tertiary": "#e6ffee",
        "on-tertiary-container": "#005a3c",
        "on-tertiary-fixed": "#00452d",
        "on-tertiary-fixed-variant": "#006544",
        
        // Error colors
        "error": "#9f403d",
        "error-dim": "#4e0309",
        "error-container": "#fe8983",
        "on-error": "#fff7f6",
        "on-error-container": "#752121",
        
        // Outline colors
        "outline": "#737c7f",
        "outline-variant": "#abb3b7",
        
        // Inverse colors
        "inverse-surface": "#0c0f10",
        "inverse-on-surface": "#9b9d9e",
        
        // Background
        "background": "#f8f9fa",
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        DEFAULT: '0.5rem',
        lg: '0.75rem',
        xl: '1rem',
        full: '9999px',
      },
      animation: {
        'pulse-glow': 'pulse-glow 2s infinite',
      },
      keyframes: {
        'pulse-glow': {
          '0%, 100%': { boxShadow: '0 0 20px rgba(0, 109, 74, 0.4)' },
          '50%': { boxShadow: '0 0 40px rgba(0, 109, 74, 0.6)' },
        },
      },
    },
  },
  plugins: [],
}
