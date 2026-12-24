import { nodeServerAdapter } from "@qwik.dev/router/adapters/node-server/vite";
import { extendConfig } from "@qwik.dev/router/vite";
import baseConfig from "../../vite.config.ts";

export default extendConfig(baseConfig, () => {
  return {
    build: {
      ssr: true,
      rolldownOptions: {
        input: ["src/entry.fastify.tsx"],
      },
    },
    // a devDependency of 60 MB: only the icons used go into the server build
    ssr: { noExternal: ["lucide-static"] },
    plugins: [nodeServerAdapter({ name: "fastify" })],
  };
});
