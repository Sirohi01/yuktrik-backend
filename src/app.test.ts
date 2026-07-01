import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import {
  getLeadsForTests,
  resetLeadStoreForTests,
  setLeadNotifierForTests,
} from "./routes/leads.js";

type ApiResponseBody = {
  data?: {
    id?: string;
    status?: string;
  } | null;
  error?: {
    code?: string;
  } | null;
};

describe("API foundation", () => {
  beforeEach(() => {
    resetLeadStoreForTests();
    setLeadNotifierForTests(async () => undefined);
  });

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

  it("accepts a valid lead submission", async () => {
    const response = await request(createApp()).post("/api/v1/leads").send({
      name: "Demo User",
      email: "demo@example.com",
      company: "Example Co",
      message: "We want to discuss a website and product release plan.",
      consent: true,
      website: "",
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      data: {
        status: "received",
      },
      error: null,
      meta: {},
    });
    const body = response.body as ApiResponseBody;
    expect(body.data?.id).toEqual(expect.any(String));
  });

  it("rejects invalid lead submissions", async () => {
    const response = await request(createApp()).post("/api/v1/leads").send({
      name: "A",
      email: "not-an-email",
      message: "short",
      consent: false,
    });

    expect(response.status).toBe(400);
    const body = response.body as ApiResponseBody;
    expect(body.error?.code).toBe("VALIDATION_ERROR");
  });

  it("rejects submissions that fill the honeypot", async () => {
    const response = await request(createApp()).post("/api/v1/leads").send({
      name: "Demo User",
      email: "demo@example.com",
      message: "We want to discuss a website and product release plan.",
      consent: true,
      website: "https://spam.example.com",
    });

    expect(response.status).toBe(400);
    const body = response.body as ApiResponseBody;
    expect(body.error?.code).toBe("HONEYPOT_FILLED");
    expect(getLeadsForTests()).toHaveLength(0);
  });

  it("rejects duplicate lead submissions", async () => {
    const app = createApp();
    const payload = {
      name: "Demo User",
      email: "demo@example.com",
      message: "We want to discuss a website and product release plan.",
      consent: true,
      website: "",
    };

    await request(app).post("/api/v1/leads").send(payload);
    const response = await request(app).post("/api/v1/leads").send(payload);

    expect(response.status).toBe(409);
    const body = response.body as ApiResponseBody;
    expect(body.error?.code).toBe("DUPLICATE_LEAD");
  });

  it("rejects throttled lead submissions", async () => {
    const app = createApp();

    for (let index = 0; index < 5; index += 1) {
      await request(app)
        .post("/api/v1/leads")
        .send({
          name: `Demo User ${index}`,
          email: `demo-${index}@example.com`,
          message: "We want to discuss a website and product release plan.",
          consent: true,
          website: "",
        });
    }

    const response = await request(app).post("/api/v1/leads").send({
      name: "Demo User 6",
      email: "demo-6@example.com",
      message: "We want to discuss a website and product release plan.",
      consent: true,
      website: "",
    });

    expect(response.status).toBe(429);
    const body = response.body as ApiResponseBody;
    expect(body.error?.code).toBe("RATE_LIMITED");
  });

  it("persists a lead and retries when the notification provider fails", async () => {
    let notificationAttempts = 0;
    setLeadNotifierForTests(async () => {
      notificationAttempts += 1;
      throw new Error("Provider unavailable");
    });

    const response = await request(createApp()).post("/api/v1/leads").send({
      name: "Demo User",
      email: "demo@example.com",
      message: "We want to discuss a website and product release plan.",
      consent: true,
      website: "",
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      data: { status: "received" },
      error: null,
    });
    expect(notificationAttempts).toBe(3);
    expect(getLeadsForTests()).toEqual([
      expect.objectContaining({
        email: "demo@example.com",
        notificationStatus: "pending",
        notificationAttempts: 3,
        notificationLastError: "Provider unavailable",
      }),
    ]);
  });
});
