import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("API foundation", () => {
  it("returns the standard success envelope from health", async () => {
    const response = await request(createApp()).get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      data: {
        status: "ok",
        service: "yuktrix-tech-backend",
      },
      error: null,
      meta: {},
    });
  });

  it("returns the standard not-found envelope", async () => {
    const response = await request(createApp()).get("/api/v1/missing");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      data: null,
      error: {
        code: "NOT_FOUND",
        message: "The requested resource was not found.",
      },
      meta: {},
    });
  });

  it("sets baseline security headers", async () => {
    const response = await request(createApp()).get("/api/v1/health");

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});
