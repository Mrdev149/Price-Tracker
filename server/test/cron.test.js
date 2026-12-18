import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";
import { createPriceCheckService } from "../src/services/price-check.js";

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

async function withServer(run, dependencies = {}) {
  const server = createApp(config, dependencies).listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("cron route rejects missing and invalid bearer secrets", async () => {
  let runCount = 0;

  await withServer(
    async (baseUrl) => {
      for (const authorization of [undefined, "Bearer wrong-secret"]) {
        const response = await fetch(`${baseUrl}/api/cron/check-prices`, {
          method: "POST",
          ...(authorization ? { headers: { authorization } } : {}),
        });

        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { error: "Unauthorized" });
      }

      assert.equal(runCount, 0);
    },
    { runPriceChecks: async () => runCount++ },
  );
});

test("cron route acknowledges quickly and starts the background job", async () => {
  let resolveJob;
  let jobStarted = false;
  const job = new Promise((resolve) => {
    resolveJob = resolve;
  });

  await withServer(
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/cron/check-prices`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.cronSecret}` },
      });

      assert.equal(response.status, 202);
      assert.deepEqual(await response.json(), { status: "accepted" });
      await new Promise(setImmediate);
      assert.equal(jobStarted, true);
      resolveJob();
    },
    {
      runPriceChecks: () => {
        jobStarted = true;
        return job;
      },
    },
  );
});

class MemorySupabase {
  products;
  history = [];
  ranges = [];

  constructor(products) {
    this.products = products;
  }

  from(table) {
    return new MemoryQuery(this, table);
  }
}

class MemoryQuery {
  operation = "select";
  filters = [];
  selection = null;
  singleResult = null;

  constructor(database, table) {
    this.database = database;
    this.table = table;
  }

  select() {
    this.selection = true;
    return this;
  }

  order() {
    return this;
  }

  range(start, end) {
    this.database.ranges.push([start, end]);
    this.rangeStart = start;
    this.rangeEnd = end;
    return this;
  }

  update(values) {
    this.operation = "update";
    this.values = values;
    return this;
  }

  insert(values) {
    this.operation = "insert";
    this.values = values;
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

  maybeSingle() {
    this.singleResult = "maybe";
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve()
      .then(() => this.execute())
      .then(resolve, reject);
  }

  execute() {
    if (this.operation === "select") {
      return {
        data: this.database.products.slice(this.rangeStart, this.rangeEnd + 1),
        error: null,
      };
    }

    if (this.operation === "insert") {
      this.database.history.push(this.values);
      return { data: null, error: null };
    }

    const product = this.database.products.find((entry) =>
      this.filters.every(([column, value]) => entry[column] === value),
    );
    if (product) Object.assign(product, this.values);
    return {
      data:
        product && this.selection && this.singleResult === "maybe"
          ? { id: product.id }
          : null,
      error: null,
    };
  }
}

test("checks products in bounded batches and continues after one failure", async () => {
  const database = new MemorySupabase([
    {
      id: "product-1",
      url: "https://shop.example/1",
      current_price: "10.00",
      currency: "USD",
      name: "Old name",
      image_url: null,
    },
    {
      id: "product-2",
      url: "https://shop.example/2",
      current_price: "12.00",
      currency: "USD",
      name: "Product 2",
      image_url: null,
    },
    {
      id: "product-3",
      url: "https://shop.example/3",
      current_price: "20.00",
      currency: "USD",
      name: "Product 3",
      image_url: null,
    },
  ]);
  const checkedUrls = [];
  const failures = [];
  const service = createPriceCheckService({
    supabase: database,
    batchSize: 2,
    onProductError: (product, error) => failures.push([product.id, error]),
    scrapeProduct: async (url) => {
      checkedUrls.push(url);
      if (url.endsWith("/1")) throw new Error("Scrape failed");
      if (url.endsWith("/2")) {
        return {
          name: "Updated product 2",
          price: 9.5,
          currency: "USD",
          imageUrl: null,
        };
      }
      return {
        name: "Product 3",
        price: 20,
        currency: "USD",
        imageUrl: null,
      };
    },
  });

  const result = await service.runPriceChecks();

  assert.deepEqual(result, { checked: 3, changed: 1, failed: 1 });
  assert.equal(checkedUrls.length, 3);
  assert.deepEqual(database.ranges, [
    [0, 1],
    [2, 3],
  ]);
  assert.equal(database.products[1].current_price, 9.5);
  assert.equal(database.products[1].name, "Updated product 2");
  assert.deepEqual(database.history, [
    { product_id: "product-2", price: 9.5, currency: "USD" },
  ]);
  assert.deepEqual(
    failures.map(([product]) => product),
    ["product-1"],
  );
});

test("sends price-drop alerts without letting email failures stop checks", async () => {
  const database = new MemorySupabase([
    {
      id: "product-drop",
      user_id: "user-1",
      url: "https://shop.example/drop",
      current_price: "10.00",
      currency: "USD",
      name: "Dropped product",
      image_url: null,
    },
    {
      id: "product-rise",
      user_id: "user-2",
      url: "https://shop.example/rise",
      current_price: "10.00",
      currency: "USD",
      name: "Rising product",
      image_url: null,
    },
    {
      id: "product-other-drop",
      user_id: "user-3",
      url: "https://shop.example/other-drop",
      current_price: "15.00",
      currency: "USD",
      name: "Another dropped product",
      image_url: null,
    },
  ]);
  const alerts = [];
  const alertFailures = [];
  const service = createPriceCheckService({
    supabase: database,
    scrapeProduct: async (url) => ({
      name: "Updated product",
      price: url.endsWith("/rise") ? 12 : 8,
      currency: "USD",
      imageUrl: null,
    }),
    sendPriceDropAlert: async (alert) => {
      alerts.push(alert);
      if (alert.product.id === "product-drop") throw new Error("Email failed");
    },
    onPriceDropAlertError: (product, error) =>
      alertFailures.push([product.id, error.message]),
  });

  const result = await service.runPriceChecks();

  assert.deepEqual(result, { checked: 3, changed: 3, failed: 0 });
  assert.deepEqual(
    alerts.map(({ product, oldPrice, newPrice }) => [
      product.id,
      oldPrice,
      newPrice,
    ]),
    [
      ["product-drop", 10, 8],
      ["product-other-drop", 15, 8],
    ],
  );
  assert.deepEqual(alertFailures, [["product-drop", "Email failed"]]);
  assert.equal(database.history.length, 3);
});

test("sends a target-price alert once, even when the price is already unchanged", async () => {
  const database = new MemorySupabase([
    {
      id: "target-product",
      user_id: "user-1",
      url: "https://shop.example/target",
      current_price: "8.00",
      target_price: "10.00",
      target_price_alerted_at: null,
      currency: "USD",
      name: "Target product",
      image_url: null,
    },
  ]);
  const targetAlerts = [];
  const service = createPriceCheckService({
    supabase: database,
    scrapeProduct: async () => ({
      name: "Target product",
      price: 8,
      currency: "USD",
      imageUrl: null,
    }),
    sendTargetPriceAlert: async (alert) => targetAlerts.push(alert),
  });

  assert.deepEqual(await service.runPriceChecks(), {
    checked: 1,
    changed: 1,
    failed: 0,
  });
  assert.deepEqual(await service.runPriceChecks(), {
    checked: 1,
    changed: 0,
    failed: 0,
  });
  assert.equal(targetAlerts.length, 1);
  assert.equal(targetAlerts[0].targetPrice, 10);
  assert.equal(targetAlerts[0].currentPrice, 8);
  assert.ok(database.products[0].target_price_alerted_at);
});
