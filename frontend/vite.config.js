import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const proxy = Object.fromEntries(
  ['/api', '/docs', '/health', '/openapi.json'].map((path) => [path, 'http://127.0.0.1:3000']),
);

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Keep the React runtime cacheable across application releases.
          groups: [{ name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }],
        },
      },
    },
  },
  server: { proxy },
});
