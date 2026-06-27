import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/", (_request, response) => {
  response.json({
    data: {
      status: "ok",
      service: "yuktrix-tech-backend",
      timestamp: new Date().toISOString(),
    },
    error: null,
    meta: {},
  });
});
