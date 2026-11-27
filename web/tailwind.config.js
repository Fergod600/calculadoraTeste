/** @type {import('tailwindcss').Config} */
// Edição Conser Contabilidade: paleta da logo (azul-marinho do "CONSER" e cobre do símbolo "CS").
module.exports = {
  content: ['./index.html', './licencas.html', './assets/js/**/*.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Archivo', 'system-ui', 'sans-serif'],
      },
      colors: {
        navy: {
          50: '#eef1f7', 100: '#d9dfec', 200: '#b3bdd6', 300: '#8291b5', 400: '#4f6290',
          500: '#2e4170', 600: '#1f2f58', 700: '#172447', 800: '#101b38', 900: '#0b142b', 950: '#060c1c',
        },
        copper: {
          50: '#fbf4ee', 100: '#f5e3d3', 200: '#ebc4a4', 300: '#dc9c6c', 400: '#c97a44',
          500: '#b35f25', 600: '#9c4a12', 700: '#7f3c0f', 800: '#663110', 900: '#522910',
        },
      },
    },
  },
  plugins: [],
};
