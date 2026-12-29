/*
 * WHAT IS THIS FILE?
 *
 * It's the entry point for the Fastify server when building for production.
 *
 * Learn more about Node.js server integrations here:
 * - https://qwik.dev/docs/deployments/node/
 *
 */
import { getRequestEvent } from "@qwik.dev/router";
import { type PlatformNode } from "@qwik.dev/router/middleware/node";
import Fastify from "fastify";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { missingEnv, sessionDays } from "./lib/required-env";
import { safeUrl } from "./lib/safe-url";
import FastifyQwik from "./plugins/fastify-qwik";

declare global {
  type QwikRouterPlatform = PlatformNode;
}

// Directories where the static assets are located
const distDir = join(fileURLToPath(import.meta.url), "..", "..", "dist");
const buildDir = join(distDir, "build");
const assetsDir = join(distDir, "assets");

// Allow for dynamic port and host
const PORT = parseInt(process.env.PORT ?? "3000");
const HOST = process.env.HOST ?? "0.0.0.0";

// Optional request-aware diagnostics for crashes that escape request boundaries.
// This does not prevent Node from crashing, but it does provide better diagnostics for uncaught exceptions.
// See the Node documentation to handle uncaught exceptions and unhandled rejections in your app.
process.on("uncaughtExceptionMonitor", (error, origin) => {
  const requestEv = getRequestEvent();
  if (requestEv) {
    console.error("Unhandled exception during request", {
      origin,
      method: requestEv.method,
      url: safeUrl(requestEv.url.pathname),
      headersSent: requestEv.headersSent,
      error,
    });
    return;
  }

  console.error("Unhandled exception outside request", { origin, error });
});

const start = async () => {
  const missing = missingEnv(process.env);
  if (missing.length) {
    console.error(`Not starting. Not set: ${missing.join(", ")} (see .env.example)`);
    process.exit(1);
  }
  sessionDays(process.env.SESSION_DAYS); // throws on a value the server cannot work with

  // Create the fastify server
  // https://fastify.dev/docs/latest/Guides/Getting-Started/
  const fastify = Fastify({
    // an address that cannot be decoded never reaches the app: send it to the page for unknown ones
    frameworkErrors: (_error, _request, reply) => reply.redirect("/not-found/"),
    // URLs carry share and sign-in tokens: they must not reach the log
    logger: { serializers: { req: (req) => ({ method: req.method, url: safeUrl(req.url), remoteAddress: req.ip }) } },
  });

  // Handle Qwik Router using a plugin
  await fastify.register(FastifyQwik, { distDir, buildDir, assetsDir });

  // Start the fastify server
  await fastify.listen({ port: PORT, host: HOST });

  // In a container the server is PID 1, which ignores signals it does not handle. Running requests
  // are finished first; the database pools would keep the process alive, hence the exit.
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      // a connection with a request in it now would otherwise stay open for the whole keep-alive time
      fastify.server.keepAliveTimeout = 1;
      void fastify.close().then(() => process.exit(0));
    });
  }
};

start();
