import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { healthRouter } from "./routes/health.js";
import { leadsRouter } from "./routes/leads.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.use("/api/v1/health", healthRouter);
  app.use("/api/v1/leads", leadsRouter);

  app.use((_request, response) => {
    response.status(404).json({
      data: null,
      error: {
        code: "NOT_FOUND",
        message: "The requested resource was not found.",
      },
      meta: {},
    });
  });

  return app;
}
