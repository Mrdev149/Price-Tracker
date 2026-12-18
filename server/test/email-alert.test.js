import assert from "node:assert/strict";
import test from "node:test";
import { createEmailAlertService } from "../src/services/email-alert.js";

const product = {
  id: "product-1",
  user_id: "user-1",
  name: '<img src=x onerror="alert(1)"> & Item',
  url: "https://shop.example/item?color=blue&size=large",
  currency: "USD",
};

function createAdminClient() {
  const lookups = [];
  return {
    lookups,
    auth: {
      admin: {
        async getUserById(userId) {
          lookups.push(userId);
          return {
            data: { user: { email: "owner@example.com" } },
            error: null,
          };
        },
      },
    },
  };
}

test("sends an escaped price-drop email to the product owner", async () => {
  const adminClient = createAdminClient();
  let requestUrl;
  let requestOptions;
  const service = createEmailAlertService({
    adminClient,
    apiKey: "resend-test-key",
    fromEmail: "tracker@example.com",
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return { ok: true };
    },
  });

  await service.sendPriceDropAlert({
    product,
    oldPrice: 42.5,
    newPrice: 35,
  });

  assert.deepEqual(adminClient.lookups, ["user-1"]);
  assert.equal(requestUrl, "https://api.resend.com/emails");
  assert.equal(requestOptions.method, "POST");
  assert.equal(requestOptions.headers.Authorization, "Bearer resend-test-key");

  const message = JSON.parse(requestOptions.body);
  assert.equal(message.from, "tracker@example.com");
  assert.deepEqual(message.to, ["owner@example.com"]);
  assert.match(message.text, /Old price: 42\.50 USD/);
  assert.match(message.text, /New price: 35\.00 USD/);
  assert.match(
    message.text,
    /https:\/\/shop\.example\/item\?color=blue&size=large/,
  );
  assert.match(
    message.html,
    /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/,
  );
  assert.doesNotMatch(message.html, /<img/);
  assert.match(
    message.html,
    /href="https:\/\/shop\.example\/item\?color=blue&amp;size=large"/,
  );
});

test("rejects unsafe product links without calling the email provider", async () => {
  const adminClient = createAdminClient();
  let requestCount = 0;
  const service = createEmailAlertService({
    adminClient,
    apiKey: "resend-test-key",
    fromEmail: "tracker@example.com",
    fetchImpl: async () => {
      requestCount += 1;
      return { ok: true };
    },
  });

  await assert.rejects(
    service.sendPriceDropAlert({
      product: { ...product, url: "javascript:alert(1)" },
      oldPrice: 42.5,
      newPrice: 35,
    }),
    /Product URL is invalid/,
  );
  assert.equal(requestCount, 0);
});

test("sends an escaped target-price email with the current and target prices", async () => {
  let requestOptions;
  const service = createEmailAlertService({
    adminClient: createAdminClient(),
    apiKey: "resend-test-key",
    fromEmail: "tracker@example.com",
    fetchImpl: async (url, options) => {
      requestOptions = options;
      return { ok: true };
    },
  });

  await service.sendTargetPriceAlert({
    product,
    targetPrice: 40,
    currentPrice: 35,
  });

  const message = JSON.parse(requestOptions.body);
  assert.equal(message.subject, "Your target price has been reached");
  assert.match(message.text, /Current price: 35\.00 USD/);
  assert.match(message.text, /Target price: 40\.00 USD/);
  assert.match(
    message.html,
    /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/,
  );
  assert.match(
    message.html,
    /href="https:\/\/shop\.example\/item\?color=blue&amp;size=large"/,
  );
});
