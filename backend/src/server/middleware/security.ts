import helmet from "helmet";
import type { RequestHandler } from "express";

export function securityMiddleware(): RequestHandler[] {
  return [
    helmet({
      contentSecurityPolicy: false, // API server, no HTML served
    }) as RequestHandler,
  ];
}
