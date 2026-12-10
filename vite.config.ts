import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // VITE_BASE=/studio-hq/ pour GitHub Pages (site servi sous un sous-chemin)
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
})
