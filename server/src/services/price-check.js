const DEFAULT_BATCH_SIZE = 10;
const PRODUCT_FIELDS =
  "id,user_id,url,name,current_price,currency,image_url,target_price,target_price_alerted_at";

function hasPriceChanged(product, scrapedProduct) {
  return (
    Number(product.current_price) !== scrapedProduct.price ||
    product.currency !== scrapedProduct.currency
  );
}

function hasProductChanged(product, scrapedProduct) {
  return (
    hasPriceChanged(product, scrapedProduct) ||
    product.name !== scrapedProduct.name ||
    product.image_url !== scrapedProduct.imageUrl
  );
}

export function createPriceCheckService({
  supabase,
  scrapeProduct,
  batchSize = DEFAULT_BATCH_SIZE,
  sendPriceDropAlert = async () => {},
  sendTargetPriceAlert = async () => {},
  onProductError = (product) =>
    console.error(`Price check failed for product ${product.id}`),
  onPriceDropAlertError = (product) =>
    console.error(`Price drop alert failed for product ${product.id}`),
  onTargetPriceAlertError = (product) =>
    console.error(`Target price alert failed for product ${product.id}`),
}) {
  if (!supabase || typeof supabase.from !== "function") {
    throw new TypeError("A Supabase admin client is required");
  }
  if (typeof scrapeProduct !== "function") {
    throw new TypeError("A product scraper is required");
  }
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new TypeError("Price check batch size must be a positive integer");
  }

  async function checkProduct(product) {
    const scrapedProduct = await scrapeProduct(product.url);
    const priceChanged = hasPriceChanged(product, scrapedProduct);
    const productChanged = hasProductChanged(product, scrapedProduct);
    const oldPrice = Number(product.current_price);
    const priceDropped =
      product.currency === scrapedProduct.currency &&
      scrapedProduct.price < oldPrice;
    const targetPrice = Number(product.target_price);
    const targetPriceReached =
      product.target_price !== null &&
      product.target_price !== undefined &&
      Number.isFinite(targetPrice) &&
      targetPrice > 0 &&
      (product.target_price_alerted_at === null ||
        product.target_price_alerted_at === undefined) &&
      product.currency === scrapedProduct.currency &&
      scrapedProduct.price <= targetPrice;

    if (!productChanged && !targetPriceReached) return false;

    if (productChanged) {
      const { error: updateError } = await supabase
        .from("products")
        .update({
          name: scrapedProduct.name,
          current_price: scrapedProduct.price,
          currency: scrapedProduct.currency,
          image_url: scrapedProduct.imageUrl,
          updated_at: new Date().toISOString(),
        })
        .eq("id", product.id);

      if (updateError)
        throw new Error("Could not update product after price check");
    }

    if (priceChanged) {
      const { error: historyError } = await supabase
        .from("price_history")
        .insert({
          product_id: product.id,
          price: scrapedProduct.price,
          currency: scrapedProduct.currency,
        });

      if (historyError) throw new Error("Could not save checked product price");

      if (priceDropped) {
        try {
          await sendPriceDropAlert({
            product,
            oldPrice,
            newPrice: scrapedProduct.price,
          });
        } catch (error) {
          try {
            onPriceDropAlertError(product, error);
          } catch {
            // A reporting failure must not stop checks for other products.
          }
        }
      }
    }

    let targetAlertSent = false;
    if (targetPriceReached) {
      const { data: claimedAlert, error: claimError } = await supabase
        .from("products")
        .update({ target_price_alerted_at: new Date().toISOString() })
        .eq("id", product.id)
        .is("target_price_alerted_at", null)
        .select("id")
        .maybeSingle();

      if (claimError) {
        throw new Error("Could not mark target price alert as sent");
      }

      if (claimedAlert) {
        targetAlertSent = true;
        try {
          await sendTargetPriceAlert({
            product,
            targetPrice,
            currentPrice: scrapedProduct.price,
          });
        } catch (error) {
          try {
            onTargetPriceAlertError(product, error);
          } catch {
            // A reporting failure must not stop checks for other products.
          }
        }
      }
    }

    return productChanged || targetAlertSent;
  }

  async function processBatch(products) {
    const results = await Promise.allSettled(products.map(checkProduct));
    let changed = 0;
    let failed = 0;

    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        if (result.value) changed += 1;
        return;
      }

      failed += 1;
      try {
        onProductError(products[index], result.reason);
      } catch {
        // A reporting failure must not stop checks for other products.
      }
    });

    return { changed, failed };
  }

  async function runPriceChecks() {
    let offset = 0;
    let checked = 0;
    let changed = 0;
    let failed = 0;

    while (true) {
      const { data: products, error } = await supabase
        .from("products")
        .select(PRODUCT_FIELDS)
        .order("id", { ascending: true })
        .range(offset, offset + batchSize - 1);

      if (error || !Array.isArray(products)) {
        throw new Error("Could not load products for price checks");
      }
      if (products.length === 0) break;

      const result = await processBatch(products);
      checked += products.length;
      changed += result.changed;
      failed += result.failed;
      offset += products.length;

      if (products.length < batchSize) break;
    }

    return { checked, changed, failed };
  }

  return { runPriceChecks };
}
