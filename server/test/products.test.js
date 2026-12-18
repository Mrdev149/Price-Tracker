import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";

const USER_A = "user-a";
const USER_B = "user-b";
const AUTHORIZATION = {
  [USER_A]: "Bearer user-a-token",
  [USER_B]: "Bearer user-b-token",
};
const config = {
  clientUrl: "http://localhost:5173",
  supabaseUrl: "https://project.example.supabase.co",
  supabasePublishableKey: "test-publishable-key",
  supabaseSecretKey: "test-secret-key",
  firecrawlApiKey: "test-firecrawl-key",
  cronSecret: "test-cron-secret",
  resendApiKey: "test-resend-key",
  resendFromEmail: "onboarding@resend.dev",
};

class TestDatabase {
  products = [];
  history = [];
  failHistoryInsert = false;

  clientFor(userId) {
    return { from: (table) => new TestQuery(this, userId, table) };
  }
}

class TestQuery {
  filters = [];
  orders = [];
  selection = "*";
  operation = "select";
  singleResult = null;

  constructor(database, userId, table) {
    this.database = database;
    this.userId = userId;
    this.table = table;
  }

  select(selection = "*") {
    this.selection = selection;
    return this;
  }

  insert(values) {
    this.operation = "insert";
    this.values = values;
    return this;
  }

  delete() {
    this.operation = "delete";
    return this;
  }

  eq(column, value) {
    this.filters.push([column, value]);
    return this;
  }

  is(column, value) {
    this.filters.push([column, value]);
    return this;
  }

  order(column, { ascending }) {
    this.orders.push([column, ascending]);
    return this;
  }

  maybeSingle() {
    this.singleResult = "maybe";
    return this;
  }

  single() {
    this.singleResult = "single";
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve()
      .then(() => this.execute())
      .then(resolve, reject);
  }

  execute() {
    const records =
      this.table === "products"
        ? this.database.products
        : this.database.history;

    if (this.operation === "insert") return this.insertRecord();

    const ownedRecords = records.filter((record) => this.isOwned(record));
    const matches = ownedRecords.filter((record) =>
      this.filters.every(([column, value]) => record[column] === value),
    );

    if (this.operation === "delete") {
      const deleted = new Set(matches);
      const remainingRecords = records.filter((record) => !deleted.has(record));
      if (this.table === "products") {
        this.database.products = remainingRecords;
        this.database.history = this.database.history.filter(
          (entry) =>
            !matches.some((product) => product.id === entry.product_id),
        );
      } else {
        this.database.history = remainingRecords;
      }
    }

    for (const [column, ascending] of this.orders) {
      matches.sort((left, right) => {
        const order = String(left[column]).localeCompare(String(right[column]));
        return ascending ? order : -order;
      });
    }

    const data = matches.map((record) => this.project(record));
    if (this.operation === "update") {
      for (const record of matches) Object.assign(record, this.values);
      const updatedData = this.selection
        ? matches.map((record) => this.project(record))
        : null;
      return {
        data:
          this.singleResult === "maybe"
            ? (updatedData?.[0] ?? null)
            : updatedData,
        error: null,
      };
    }
    if (this.singleResult === "single") {
      return data.length === 1
        ? { data: data[0], error: null }
        : { data: null, error: { code: "PGRST116" } };
    }
    if (this.singleResult === "maybe") {
      return { data: data[0] ?? null, error: null };
    }
    return { data, error: null };
  }

  insertRecord() {
    if (this.table === "products") {
      const duplicate = this.database.products.some(
        (product) =>
          product.user_id === this.userId && product.url === this.values.url,
      );
      if (duplicate) return { data: null, error: { code: "23505" } };

      const product = {
        id: randomUUID(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...this.values,
      };
      this.database.products.push(product);
      return { data: this.project(product), error: null };
    }

    if (this.database.failHistoryInsert) {
      return { data: null, error: { code: "TEST_HISTORY_INSERT_FAILED" } };
    }

    const product = this.database.products.find(
      (row) => row.id === this.values.product_id && row.user_id === this.userId,
    );
    if (!product) return { data: null, error: { code: "42501" } };

    const historyEntry = {
      id: randomUUID(),
      checked_at: new Date().toISOString(),
      ...this.values,
    };
    this.database.history.push(historyEntry);
    return { data: historyEntry, error: null };
  }

  isOwned(record) {
    if (this.table === "products") return record.user_id === this.userId;
    return this.database.products.some(
      (product) =>
        product.id === record.product_id && product.user_id === this.userId,
    );
  }

  project(record) {
    if (this.selection === "*") return { ...record };
    const columns = this.selection.split(",").map((column) => column.trim());
    return Object.fromEntries(
      columns.map((column) => [column, record[column]]),
    );
  }
}

function createTestApp({ maxProductAdditions, productAdditionWindowMs } = {}) {
  const database = new TestDatabase();
  const scrapedUrls = [];
  const app = createApp(config, {
    authenticate(request, response, next) {
      const userId = Object.entries(AUTHORIZATION).find(
        ([, authorization]) => authorization === request.get("authorization"),
      )?.[0];
      if (!userId) return response.status(401).json({ error: "Unauthorized" });
      request.user = { id: userId };
      request.supabase = database.clientFor(userId);
      return next();
    },
    async validateUrl(value) {
      try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol)) throw new Error();
        url.hash = "";
        return url.href;
      } catch {
        const error = new Error("Invalid URL");
        error.statusCode = 400;
        error.safeMessage = "Invalid URL";
        throw error;
      }
    },
    async scrapeProduct(url) {
      scrapedUrls.push(url);
      return {
        name: "Example product",
        price: 19.99,
        currency: "USD",
        imageUrl: "https://images.example.com/product.jpg",
      };
    },
    maxProductAdditions,
    productAdditionWindowMs,
  });

  return { app, database, scrapedUrls };
}

async function withServer(app, run) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function authHeaders(userId) {
  return { Authorization: AUTHORIZATION[userId] };
}

test("product routes require authentication", async () => {
  const { app } = createTestApp();
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products`);
    assert.equal(response.status, 401);
  });
});

test("creates a product with its first price and isolates all product operations", async () => {
  const { app, database } = createTestApp();
  await withServer(app, async (baseUrl) => {
    const createResponse = await fetch(`${baseUrl}/api/products`, {
      method: "POST",
      headers: { ...authHeaders(USER_A), "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://shop.example/item#details",
        targetPrice: 15.5,
      }),
    });
    assert.equal(createResponse.status, 201);
    const { product } = await createResponse.json();
    assert.equal(product.user_id, USER_A);
    assert.equal(product.url, "https://shop.example/item");
    assert.equal(product.current_price, 19.99);
    assert.equal(product.target_price, 15.5);
    assert.equal(database.history.length, 1);
    assert.equal(database.history[0].product_id, product.id);
    assert.equal(database.history[0].price, product.current_price);

    const ownProductsResponse = await fetch(`${baseUrl}/api/products`, {
      headers: authHeaders(USER_A),
    });
    assert.deepEqual((await ownProductsResponse.json()).products, [product]);

    const otherProductsResponse = await fetch(`${baseUrl}/api/products`, {
      headers: authHeaders(USER_B),
    });
    assert.deepEqual((await otherProductsResponse.json()).products, []);

    const ownHistoryResponse = await fetch(
      `${baseUrl}/api/products/${product.id}/history`,
      { headers: authHeaders(USER_A) },
    );
    assert.equal(ownHistoryResponse.status, 200);
    assert.equal((await ownHistoryResponse.json()).history.length, 1);

    const otherHistoryResponse = await fetch(
      `${baseUrl}/api/products/${product.id}/history`,
      { headers: authHeaders(USER_B) },
    );
    assert.equal(otherHistoryResponse.status, 404);

    const otherDeleteResponse = await fetch(
      `${baseUrl}/api/products/${product.id}`,
      { method: "DELETE", headers: authHeaders(USER_B) },
    );
    assert.equal(otherDeleteResponse.status, 404);
    assert.equal(database.products.length, 1);

    const ownDeleteResponse = await fetch(
      `${baseUrl}/api/products/${product.id}`,
      { method: "DELETE", headers: authHeaders(USER_A) },
    );
    assert.equal(ownDeleteResponse.status, 204);
    assert.equal(database.products.length, 0);
    assert.equal(database.history.length, 0);
  });
});

test("rejects invalid target prices", async () => {
  const { app, scrapedUrls } = createTestApp();
  await withServer(app, async (baseUrl) => {
    for (const targetPrice of [-1, 0, "12.345", "not-a-price"]) {
      const response = await fetch(`${baseUrl}/api/products`, {
        method: "POST",
        headers: { ...authHeaders(USER_A), "Content-Type": "application/json" },
        body: JSON.stringify({
          url: "https://shop.example/item",
          targetPrice,
        }),
      });

      assert.equal(response.status, 400);
    }
    assert.deepEqual(scrapedUrls, []);
  });
});

test("rejects invalid URLs and duplicate products without another scrape", async () => {
  const { app, scrapedUrls } = createTestApp();
  await withServer(app, async (baseUrl) => {
    const invalidResponse = await fetch(`${baseUrl}/api/products`, {
      method: "POST",
      headers: { ...authHeaders(USER_A), "Content-Type": "application/json" },
      body: JSON.stringify({ url: "javascript:alert(1)" }),
    });
    assert.equal(invalidResponse.status, 400);

    const addProduct = () =>
      fetch(`${baseUrl}/api/products`, {
        method: "POST",
        headers: { ...authHeaders(USER_A), "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://shop.example/item" }),
      });
    assert.equal((await addProduct()).status, 201);
    const duplicateResponse = await addProduct();
    assert.equal(duplicateResponse.status, 409);
    assert.deepEqual(scrapedUrls, ["https://shop.example/item"]);
  });
});

test("rolls back a product if saving its initial price fails", async () => {
  const { app, database } = createTestApp();
  database.failHistoryInsert = true;
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products`, {
      method: "POST",
      headers: { ...authHeaders(USER_A), "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://shop.example/item" }),
    });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Internal server error" });
    assert.equal(database.products.length, 0);
    assert.equal(database.history.length, 0);
  });
});

test("rate limits product additions per user", async () => {
  const { app, scrapedUrls } = createTestApp({ maxProductAdditions: 1 });
  await withServer(app, async (baseUrl) => {
    const addProduct = (url) =>
      fetch(`${baseUrl}/api/products`, {
        method: "POST",
        headers: { ...authHeaders(USER_A), "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
    assert.equal((await addProduct("https://shop.example/first")).status, 201);
    const limitedResponse = await addProduct("https://shop.example/second");
    assert.equal(limitedResponse.status, 429);
    assert.ok(Number(limitedResponse.headers.get("retry-after")) >= 1);
    assert.deepEqual(scrapedUrls, ["https://shop.example/first"]);
  });
});

test("validates product IDs before querying Supabase", async () => {
  const { app } = createTestApp();
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/products/not-a-uuid/history`, {
      headers: authHeaders(USER_A),
    });
    assert.equal(response.status, 400);
  });
});
