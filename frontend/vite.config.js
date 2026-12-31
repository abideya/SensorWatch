import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Content Security Policy, added to production builds only (the dev server needs inline scripts).
// If the API moves to a custom domain, add it to connect-src.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://*.execute-api.us-east-1.amazonaws.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const csp = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head' },
  ],
};

export default defineConfig({
  plugins: [react(), csp],
  base: './', // relative paths so the build works from an S3 website bucket
});
