import fastifyStatic from "@fastify/static";
import { createQwikRouter } from "@qwik.dev/router/middleware/node";
import type { FastifyPluginAsync } from "fastify";
import fastifyPlugin from "fastify-plugin";
import { join } from "node:path";

import render from "../entry.ssr";
import { clientIp } from "../lib/client-ip";

export interface FastifyQwikOptions {
  distDir: string;
  buildDir: string;
  assetsDir: string;
}

const { router } = createQwikRouter({
  render,
  // done by routes/plugin.ts, so that a refused request gets a page of the app
  checkOrigin: false,
  getClientConn: (req) => ({ ip: clientIp(req.headers, req.socket.remoteAddress, process.env.CLIENT_IP_HEADER) }),
});

const qwikPlugin: FastifyPluginAsync<FastifyQwikOptions> = async (fastify, options) => {
  const { buildDir, distDir, assetsDir } = options;

  fastify.register(fastifyStatic, {
    root: buildDir,
    prefix: "/build",
    immutable: true,
    maxAge: "1y",
    decorateReply: false,
  });

  fastify.register(fastifyStatic, {
    root: assetsDir,
    prefix: "/assets",
    immutable: true,
    maxAge: "1y",
  });

  // dot directories are ignored in `distDir` (keeps any stray dotfile private), so this one is served by itself
  fastify.register(fastifyStatic, {
    root: join(distDir, ".well-known"),
    prefix: "/.well-known",
    decorateReply: false,
  });

  fastify.register(fastifyStatic, {
    root: distDir,
    redirect: false,
    decorateReply: false,
  });

  fastify.removeAllContentTypeParsers();

  fastify.setNotFoundHandler(async (request, response) => {
    await router(
      request.raw,
      response.raw,
      (err) => {
        if (err && !response.sent) {
          response.send(err);
        }
      },
      { bodyLimit: request.routeOptions.bodyLimit },
    );
  });
};

export default fastifyPlugin(qwikPlugin, { fastify: ">=4.0.0 <6.0.0" });
