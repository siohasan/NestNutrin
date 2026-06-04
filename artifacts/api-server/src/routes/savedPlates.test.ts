import { describe, it, expect, beforeEach, vi } from "vitest";
import express, { type Request, type Response, type NextFunction } from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

/**
 * Controls how the fake Supabase client responds and records the last
 * query that ran so tests can assert user-scoping and payloads.
 */
const controller: {
  result: { data: unknown; error: { code?: string; message?: string } | null };
  lastTable: string | null;
  lastOp: string | null;
  lastFilters: Record<string, unknown>;
  lastInsert: unknown;
  lastUpdate: unknown;
} = {
  result: { data: [], error: null },
  lastTable: null,
  lastOp: null,
  lastFilters: {},
  lastInsert: null,
  lastUpdate: null,
};

/** Minimal chainable, thenable stand-in for the supabase-js query builder. */
class FakeQuery {
  private filters: Record<string, unknown> = {};
  constructor(private table: string) {}
  select() {
    return this;
  }
  insert(payload: unknown) {
    controller.lastOp = "insert";
    controller.lastInsert = payload;
    return this;
  }
  update(payload: unknown) {
    controller.lastOp = "update";
    controller.lastUpdate = payload;
    return this;
  }
  delete() {
    controller.lastOp = "delete";
    return this;
  }
  eq(col: string, val: unknown) {
    this.filters[col] = val;
    return this;
  }
  order() {
    return this;
  }
  limit() {
    return this;
  }
  single() {
    return this;
  }
  maybeSingle() {
    return this;
  }
  // Make the builder awaitable: resolves to the configured result.
  then<T>(
    resolve: (value: typeof controller.result) => T,
    reject?: (reason: unknown) => T,
  ): Promise<T> {
    controller.lastTable = this.table;
    controller.lastFilters = this.filters;
    if (controller.lastOp === null) controller.lastOp = "select";
    return Promise.resolve(controller.result).then(resolve, reject);
  }
}

const TEST_USER_ID = "user-123";
let authUserId = TEST_USER_ID;

vi.mock("../lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => new FakeQuery(table),
  },
}));

vi.mock("../middlewares/auth", () => ({
  requireAuth: (req: Request, res: Response, next: NextFunction) => {
    if (!authUserId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    (req as Request & { userId?: string }).userId = authUserId;
    next();
  },
}));

// Import the router AFTER the mocks are registered.
const { default: savedPlatesRouter } = await import("./savedPlates");
const { sanitizeDishes } = await import("./savedPlates");

function startServer(): Promise<{ base: string; server: Server }> {
  const app = express();
  app.use(express.json());
  app.use("/api", savedPlatesRouter);
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const { port } = server.address() as AddressInfo;
      resolve({ base: `http://127.0.0.1:${port}`, server });
    });
  });
}

async function body(res: globalThis.Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

let base: string;
let server: Server;

beforeEach(async () => {
  controller.result = { data: [], error: null };
  controller.lastTable = null;
  controller.lastOp = null;
  controller.lastFilters = {};
  controller.lastInsert = null;
  controller.lastUpdate = null;
  authUserId = TEST_USER_ID;
  if (server) server.close();
  const started = await startServer();
  base = started.base;
  server = started.server;
});

describe("sanitizeDishes", () => {
  it("coerces name, ingredients, and grams into clean shapes", () => {
    const out = sanitizeDishes([
      { name: "Idli", ingredients: ["rice", "dal"], grams: 250 },
    ]);
    expect(out).toEqual([
      { name: "Idli", ingredients: ["rice", "dal"], grams: 250 },
    ]);
  });

  it("returns [] for non-array input", () => {
    expect(sanitizeDishes(null)).toEqual([]);
    expect(sanitizeDishes("nope")).toEqual([]);
    expect(sanitizeDishes({})).toEqual([]);
  });

  it("skips non-object entries", () => {
    expect(sanitizeDishes([null, 5, "x", { name: "Dosa", grams: 100 }])).toEqual(
      [{ name: "Dosa", ingredients: [], grams: 100 }],
    );
  });

  it("defaults a missing name to 'Dish' and caps it at 200 chars", () => {
    const long = "a".repeat(500);
    const out = sanitizeDishes([{ grams: 10 }, { name: long, grams: 10 }]);
    expect(out[0]!.name).toBe("Dish");
    expect(out[1]!.name).toHaveLength(200);
  });

  it("stringifies ingredients, drops blanks, and caps at 100", () => {
    const many = Array.from({ length: 150 }, (_, i) => `ing${i}`);
    const out = sanitizeDishes([
      { name: "X", ingredients: [1, "  ", "ok", ""], grams: 0 },
      { name: "Y", ingredients: many, grams: 0 },
    ]);
    expect(out[0]!.ingredients).toEqual(["1", "ok"]);
    expect(out[1]!.ingredients).toHaveLength(100);
  });

  it("rounds and floors grams, and zeroes non-finite values", () => {
    const out = sanitizeDishes([
      { name: "A", grams: 12.6 },
      { name: "B", grams: -5 },
      { name: "C", grams: "not a number" },
    ]);
    expect(out[0]!.grams).toBe(13);
    expect(out[1]!.grams).toBe(0);
    expect(out[2]!.grams).toBe(0);
  });

  it("caps the dish list at 50 entries", () => {
    const dishes = Array.from({ length: 80 }, (_, i) => ({
      name: `D${i}`,
      grams: 1,
    }));
    expect(sanitizeDishes(dishes)).toHaveLength(50);
  });
});

describe("POST /api/saved-plates", () => {
  it("rejects a missing/blank name with 400", async () => {
    const res = await fetch(`${base}/api/saved-plates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "   ", dishes: [{ name: "Idli", grams: 1 }] }),
    });
    expect(res.status).toBe(400);
    expect((await body(res)).error).toMatch(/name is required/);
  });

  it("rejects an empty dish list with 400", async () => {
    const res = await fetch(`${base}/api/saved-plates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "My Plate", dishes: [] }),
    });
    expect(res.status).toBe(400);
    expect((await body(res)).error).toMatch(/at least one dish/);
  });

  it("inserts a sanitized plate scoped to the authenticated user", async () => {
    controller.result = {
      data: { id: "p1", name: "My Plate", dishes: [] },
      error: null,
    };
    const res = await fetch(`${base}/api/saved-plates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "  My Plate  ",
        dishes: [{ name: "Idli", ingredients: ["rice"], grams: 250.4 }],
      }),
    });
    expect(res.status).toBe(201);
    const insert = controller.lastInsert as {
      user_id: string;
      name: string;
      dishes: Array<{ name: string; grams: number }>;
    };
    expect(insert.user_id).toBe(TEST_USER_ID);
    expect(insert.name).toBe("My Plate");
    expect(insert.dishes).toEqual([
      { name: "Idli", ingredients: ["rice"], grams: 250 },
    ]);
  });

  it("returns 503 when the saved_plates table is missing", async () => {
    controller.result = { data: null, error: { code: "PGRST205" } };
    const res = await fetch(`${base}/api/saved-plates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Plate", dishes: [{ name: "Idli", grams: 1 }] }),
    });
    expect(res.status).toBe(503);
    expect((await body(res)).error).toMatch(/not yet set up/);
  });

  it("returns 401 when unauthenticated", async () => {
    authUserId = "";
    const res = await fetch(`${base}/api/saved-plates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Plate", dishes: [{ name: "Idli", grams: 1 }] }),
    });
    expect(res.status).toBe(401);
  });
});

describe("GET /api/saved-plates", () => {
  it("lists plates scoped to the authenticated user", async () => {
    controller.result = {
      data: [{ id: "p1", name: "Plate", dishes: [] }],
      error: null,
    };
    const res = await fetch(`${base}/api/saved-plates`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ id: "p1", name: "Plate", dishes: [] }]);
    expect(controller.lastTable).toBe("saved_plates");
    expect(controller.lastFilters.user_id).toBe(TEST_USER_ID);
  });

  it("degrades gracefully to [] when the table is missing", async () => {
    controller.result = { data: null, error: { code: "PGRST205" } };
    const res = await fetch(`${base}/api/saved-plates`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("returns 500 on an unexpected error", async () => {
    controller.result = { data: null, error: { code: "OTHER", message: "boom" } };
    const res = await fetch(`${base}/api/saved-plates`);
    expect(res.status).toBe(500);
  });
});

describe("DELETE /api/saved-plates/:id", () => {
  it("deletes only the row matching id AND the authenticated user", async () => {
    controller.result = { data: null, error: null };
    const res = await fetch(`${base}/api/saved-plates/abc`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect((await body(res)).success).toBe(true);
    expect(controller.lastOp).toBe("delete");
    expect(controller.lastFilters.id).toBe("abc");
    expect(controller.lastFilters.user_id).toBe(TEST_USER_ID);
  });

  it("still reports success when the table is missing", async () => {
    controller.result = { data: null, error: { code: "PGRST205" } };
    const res = await fetch(`${base}/api/saved-plates/abc`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect((await body(res)).success).toBe(true);
  });
});
