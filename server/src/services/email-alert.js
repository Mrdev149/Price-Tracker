const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_TIMEOUT_MS = 10_000;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

function getSafeProductUrl(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error("Product URL is invalid for an email alert");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error("Product URL is invalid for an email alert");
  }

  return url.href;
}

function formatPrice(price, currency) {
  return `${Number(price).toFixed(2)} ${currency}`;
}

function createEmailContent({ product, oldPrice, newPrice }) {
  const name = escapeHtml(product.name);
  const url = getSafeProductUrl(product.url);
  const escapedUrl = escapeHtml(url);
  const oldPriceText = formatPrice(oldPrice, product.currency);
  const newPriceText = formatPrice(newPrice, product.currency);

  return {
    subject: "Price drop alert for a tracked product",
    html: `<p>The price of <strong>${name}</strong> has dropped.</p><p>Old price: ${escapeHtml(oldPriceText)}<br>New price: ${escapeHtml(newPriceText)}</p><p><a href="${escapedUrl}">View product</a></p>`,
    text: `The price of ${product.name} has dropped.\nOld price: ${oldPriceText}\nNew price: ${newPriceText}\nView product: ${url}`,
  };
}

function createTargetPriceEmailContent({ product, targetPrice, currentPrice }) {
  const name = escapeHtml(product.name);
  const url = getSafeProductUrl(product.url);
  const escapedUrl = escapeHtml(url);
  const targetPriceText = formatPrice(targetPrice, product.currency);
  const currentPriceText = formatPrice(currentPrice, product.currency);

  return {
    subject: "Your target price has been reached",
    html: `<p>The price of <strong>${name}</strong> has reached your target.</p><p>Current price: ${escapeHtml(currentPriceText)}<br>Target price: ${escapeHtml(targetPriceText)}</p><p><a href="${escapedUrl}">View product</a></p>`,
    text: `The price of ${product.name} has reached your target.\nCurrent price: ${currentPriceText}\nTarget price: ${targetPriceText}\nView product: ${url}`,
  };
}

export function createEmailAlertService({
  adminClient,
  apiKey,
  fromEmail,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (typeof adminClient?.auth?.admin?.getUserById !== "function") {
    throw new TypeError("A Supabase admin client is required for email alerts");
  }
  if (typeof apiKey !== "string" || apiKey.trim() === "") {
    throw new Error("RESEND_API_KEY is required");
  }
  if (typeof fromEmail !== "string" || fromEmail.trim() === "") {
    throw new Error("RESEND_FROM_EMAIL is required");
  }
  if (typeof fetchImpl !== "function") {
    throw new TypeError("A fetch implementation is required");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error("Email timeout must be a positive integer");
  }

  async function sendEmail(product, content) {
    const { data, error } = await adminClient.auth.admin.getUserById(
      product.user_id,
    );
    const recipient = data?.user?.email;

    if (error || typeof recipient !== "string" || recipient.trim() === "") {
      throw new Error("Could not find product owner email address");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(RESEND_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail.trim(),
          to: [recipient],
          ...content,
        }),
        signal: controller.signal,
      });

      if (!response.ok) throw new Error("Resend could not deliver email alert");
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error("Email alert request timed out");
      }
      if (error.message === "Resend could not deliver email alert") throw error;
      throw new Error("Email alert request failed");
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    async sendPriceDropAlert({ product, oldPrice, newPrice }) {
      await sendEmail(
        product,
        createEmailContent({ product, oldPrice, newPrice }),
      );
    },
    async sendTargetPriceAlert({ product, targetPrice, currentPrice }) {
      await sendEmail(
        product,
        createTargetPriceEmailContent({
          product,
          targetPrice,
          currentPrice,
        }),
      );
    },
  };
}
