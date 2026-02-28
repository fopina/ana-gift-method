import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import fs from 'fs';

export default defineConfig({
  plugins: [preact()],
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    https: {
      key: fs.readFileSync('.cert/key.pem'),
      cert: fs.readFileSync('.cert/cert.pem')
    }
  }
});
