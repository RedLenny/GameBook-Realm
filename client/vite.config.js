import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.PROXY_TARGET || 'http://localhost:3001';

  return {
    plugins: [react()],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'react',
                test: /node_modules[\\/](react|react-dom|react-router|react-router-dom)[\\/]/,
                priority: 1,
              },
              { name: 'mui', test: /node_modules[\\/](@mui|@emotion)[\\/]/ },
            ],
          },
        },
      },
    },
    server: {
      port: Number(env.CLIENT_PORT || 5173),
      strictPort: true,
      proxy: {
        '/api': { target, changeOrigin: true },
      },
    },
  };
});
