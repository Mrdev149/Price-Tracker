import { Router } from "express";
import { validateProductUrl } from "../services/url-safety.js";

const DEFAULT_MAX_ADDITIONS = 5;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class ProductApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "ProductApiError";
    this.statusCode = statusCode;
    this.safeMessage = message;
  }
}

function createAdditionRateLimiter({ maxAdditions, windowMs }) {
  const additionsByUser = new Map();

  return function limitProductAdditions(request, response, next) {
    const now = Date.now();

    for (const [userId, timestamps] of additionsByUser) {
      const recentTimestamps = timestamps.filter(
        (timestamp) => now - timestamp < windowMs,
      );
      if (recentTimestamps.length === 0) {
        additionsByUser.delete(userId);
      } else {
        additionsByUser.set(userId, recentTimestamps);
      }
    }

    const timestamps = additionsByUser.get(request.user.id) ?? [];
    if (timestamps.length >= maxAdditions) {
      const retryAfter = Math.max(
        1,
        Math.ceil((timestamps[0] + windowMs - now) / 1000),
      );
      response.set("Retry-After", String(retryAfter));
      return response
        .status(429)
        .json({ error: "Too many product additions. Try again later." });
    }

    timestamps.push(now);
    additionsByUser.set(request.user.id, timestamps);
    return next();
  };
}

function isDuplicateError(error) {
  return error?.code === "23505";
}

function requireProductId(id) {
  if (!UUID_PATTERN.test(id)) {
    throw new ProductApiError(400, "Product ID must be a valid UUID");
  }
}

function parseTargetPrice(value) {
  if (value === undefined || value === null || value === "") return null;

  const rawPrice = typeof value === "string" ? value.trim() : String(value);
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(rawPrice)) {
    throw new ProductApiError(
      400,
      "Target price must be positive with at most two decimal places",
    );
  }

  const targetPrice = Number(rawPrice);
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
    throw new ProductApiError(
      400,
      "Target price must be positive with at most two decimal places",
    );
  }

  return targetPrice;
}

export function createProductsRouter({
  authenticate,
  scrapeProduct,
  validateUrl = validateProductUrl,
  maxAdditions = DEFAULT_MAX_ADDITIONS,
  windowMs = DEFAULT_WINDOW_MS,
}) {
  const router = Router();
  const limitProductAdditions = createAdditionRateLimiter({
    maxAdditions,
    windowMs,
  });

  router.use(authenticate);

  router.get("/", async (request, response) => {
    const { data, error } = await request.supabase
      .from("products")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;

    return response.json({ products: data });
  });

  router.post("/", limitProductAdditions, async (request, response) => {
    const rawUrl = request.body?.url;
    if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
      throw new ProductApiError(400, "A product URL is required");
    }
    const targetPrice = parseTargetPrice(request.body?.targetPrice);

    const url = await validateUrl(rawUrl);
    const { data: duplicate, error: duplicateError } = await request.supabase
      .from("products")
      .select("id")
      .eq("user_id", request.user.id)
      .eq("url", url)
      .maybeSingle();

    if (duplicateError) throw duplicateError;
    if (duplicate) {
      throw new ProductApiError(409, "This product is already being tracked");
    }

    const scrapedProduct = await scrapeProduct(url);
    const { data: product, error: productError } = await request.supabase
      .from("products")
      .insert({
        user_id: request.user.id,
        url,
        name: scrapedProduct.name,
        current_price: scrapedProduct.price,
        currency: scrapedProduct.currency,
        image_url: scrapedProduct.imageUrl,
        target_price: targetPrice,
      })
      .select("*")
      .single();

    if (productError) {
      if (isDuplicateError(productError)) {
        throw new ProductApiError(409, "This product is already being tracked");
      }
      throw productError;
    }

    const { error: historyError } = await request.supabase
      .from("price_history")
      .insert({
        product_id: product.id,
        price: scrapedProduct.price,
        currency: scrapedProduct.currency,
      });

    if (historyError) {
      const { error: rollbackError } = await request.supabase
        .from("products")
        .delete()
        .eq("id", product.id);

      if (rollbackError) {
        throw new Error("Could not roll back the incomplete product creation");
      }

      throw new Error("Could not save the initial product price");
    }

    return response.status(201).json({ product });
  });

  router.delete("/:id", async (request, response) => {
    requireProductId(request.params.id);

    const { data: product, error } = await request.supabase
      .from("products")
      .delete()
      .eq("id", request.params.id)
      .select("id")
      .maybeSingle();

    if (error) throw error;
    if (!product) throw new ProductApiError(404, "Product not found");

    return response.status(204).end();
  });

  router.get("/:id/history", async (request, response) => {
    requireProductId(request.params.id);

    const { data: product, error: productError } = await request.supabase
      .from("products")
      .select("id")
      .eq("id", request.params.id)
      .maybeSingle();

    if (productError) throw productError;
    if (!product) throw new ProductApiError(404, "Product not found");

    const { data, error } = await request.supabase
      .from("price_history")
      .select("*")
      .eq("product_id", request.params.id)
      .order("checked_at", { ascending: true });

    if (error) throw error;

    return response.json({ history: data });
  });

  return router;
}
