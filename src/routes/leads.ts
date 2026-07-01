import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Router } from "express";
import nodemailer from "nodemailer";
import { z } from "zod";
import { env } from "../config/env.js";

export const leadsRouter = Router();

type NotificationStatus = "pending" | "sent";

export type LeadRecord = {
  id: string;
  name: string;
  email: string;
  company?: string;
  message: string;
  consent: true;
  createdAt: string;
  notificationStatus: NotificationStatus;
  notificationAttempts: number;
  notificationLastError?: string;
  notifiedAt?: string;
};

type LeadNotifier = (lead: LeadRecord) => Promise<void>;

const leads: LeadRecord[] = [];
const attemptsByIp = new Map<string, number[]>();
let loaded = false;
let persistenceQueue = Promise.resolve();

const leadSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  company: z.string().trim().max(160).optional().or(z.literal("")),
  message: z.string().trim().min(20).max(2000),
  consent: z.literal(true),
  website: z.string().max(0).optional().or(z.literal("")),
});

const transport =
  env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD && env.SMTP_FROM && env.LEADS_TO_EMAIL
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASSWORD,
        },
      })
    : null;

const smtpNotifier: LeadNotifier = async (lead) => {
  if (!transport || !env.SMTP_FROM || !env.LEADS_TO_EMAIL) {
    throw new Error("SMTP is not configured");
  }

  await transport.sendMail({
    from: env.SMTP_FROM,
    to: env.LEADS_TO_EMAIL,
    replyTo: lead.email,
    subject: `New Yuktrix enquiry from ${lead.name}`,
    text: [
      `Lead ID: ${lead.id}`,
      `Name: ${lead.name}`,
      `Email: ${lead.email}`,
      `Company: ${lead.company ?? "Not provided"}`,
      "",
      lead.message,
    ].join("\n"),
  });
};

let notifier: LeadNotifier = smtpNotifier;

function shouldPersistToDisk() {
  return env.NODE_ENV !== "test";
}

async function loadLeads() {
  if (loaded) return;
  loaded = true;

  if (!shouldPersistToDisk()) return;

  try {
    const stored = JSON.parse(await readFile(env.LEADS_DATA_FILE, "utf8")) as LeadRecord[];
    leads.splice(0, leads.length, ...stored);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
  }
}

function persistLeads() {
  if (!shouldPersistToDisk()) return Promise.resolve();

  persistenceQueue = persistenceQueue.then(async () => {
    const temporaryPath = `${env.LEADS_DATA_FILE}.tmp`;
    await mkdir(dirname(env.LEADS_DATA_FILE), { recursive: true });
    await writeFile(temporaryPath, JSON.stringify(leads, null, 2), "utf8");
    await rename(temporaryPath, env.LEADS_DATA_FILE);
  });

  return persistenceQueue;
}

function rateLimit(ip: string) {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const attempts = (attemptsByIp.get(ip) ?? []).filter((time) => now - time < windowMs);

  if (attempts.length >= 5) {
    attemptsByIp.set(ip, attempts);
    return false;
  }

  attempts.push(now);
  attemptsByIp.set(ip, attempts);
  return true;
}

function isDuplicate(email: string) {
  const tenMinutesMs = 10 * 60 * 1000;
  const now = Date.now();

  return leads.some(
    (lead) =>
      lead.email.toLowerCase() === email.toLowerCase() &&
      now - Date.parse(lead.createdAt) < tenMinutesMs,
  );
}

async function deliverNotification(lead: LeadRecord) {
  const maximumAttempts = 3;

  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    lead.notificationAttempts += 1;

    try {
      await notifier(lead);
      lead.notificationStatus = "sent";
      lead.notifiedAt = new Date().toISOString();
      delete lead.notificationLastError;
      await persistLeads();
      return;
    } catch (error) {
      lead.notificationLastError = error instanceof Error ? error.message : "Unknown error";
      await persistLeads();
    }
  }

  console.error("Lead notification remains pending after retries", {
    leadId: lead.id,
    attempts: lead.notificationAttempts,
    error: lead.notificationLastError,
  });
}

export function resetLeadStoreForTests() {
  leads.length = 0;
  attemptsByIp.clear();
  loaded = true;
  notifier = smtpNotifier;
}

export function setLeadNotifierForTests(testNotifier: LeadNotifier) {
  notifier = testNotifier;
}

export function getLeadsForTests() {
  return structuredClone(leads);
}

leadsRouter.post("/", async (request, response) => {
  await loadLeads();
  const ip = request.ip || "unknown";

  if (!rateLimit(ip)) {
    response.status(429).json({
      data: null,
      error: {
        code: "RATE_LIMITED",
        message: "Too many lead submissions. Please try again shortly.",
      },
      meta: {},
    });
    return;
  }

  const result = leadSchema.safeParse(request.body);

  if (!result.success) {
    response.status(400).json({
      data: null,
      error: {
        code: "VALIDATION_ERROR",
        message: "Lead submission is missing required valid fields.",
        issues: result.error.flatten().fieldErrors,
      },
      meta: {},
    });
    return;
  }

  const payload = result.data;

  if (payload.website) {
    response.status(400).json({
      data: null,
      error: {
        code: "HONEYPOT_FILLED",
        message: "Lead submission could not be accepted.",
      },
      meta: {},
    });
    return;
  }

  if (isDuplicate(payload.email)) {
    response.status(409).json({
      data: null,
      error: {
        code: "DUPLICATE_LEAD",
        message: "A recent lead submission already exists for this email.",
      },
      meta: {},
    });
    return;
  }

  const lead: LeadRecord = {
    id: randomUUID(),
    name: payload.name,
    email: payload.email,
    message: payload.message,
    consent: true,
    createdAt: new Date().toISOString(),
    notificationStatus: "pending",
    notificationAttempts: 0,
  };

  if (payload.company) {
    lead.company = payload.company;
  }

  leads.push(lead);
  await persistLeads();
  await deliverNotification(lead);

  response.status(201).json({
    data: {
      id: lead.id,
      status: "received",
      receivedAt: lead.createdAt,
    },
    error: null,
    meta: {},
  });
});
