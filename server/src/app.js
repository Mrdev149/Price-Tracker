import cors from "cors";
import express from "express";
import helmet from "helmet";
import { createAuthMiddleware } from "./middleware/auth.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { createAdminClient } from "./lib/supabase.js";
import { createCronRouter } from "./routes/cron.js";
import { createProductsRouter } from "./routes/products.js";
import { createEmailAlertService } from "./services/email-alert.js";
import { createFirecrawlService } from "./services/firecrawl.js";
import { createPriceCheckService } from "./services/price-check.js";
import healthRouter from "./routes/health.js";

export function createApp(config, dependencies = {}) {
  const app = express();
  const authenticate =
    dependencies.authenticate ?? createAuthMiddleware(config);
  const scrapeProduct =
    dependencies.scrapeProduct ??
    createFirecrawlService({ apiKey: config.firecrawlApiKey }).scrapeProduct;
  let runPriceChecks = dependencies.runPriceChecks;

  if (!runPriceChecks) {
    const adminClient = dependencies.adminClient ?? createAdminClient(config);
    const emailAlertService =
      dependencies.emailAlertService ??
      createEmailAlertService({
        adminClient,
        apiKey: config.resendApiKey,
        fromEmail: config.resendFromEmail,
      });
    const sendPriceDropAlert =
      dependencies.sendPriceDropAlert ?? emailAlertService.sendPriceDropAlert;
    const sendTargetPriceAlert =
      dependencies.sendTargetPriceAlert ??
      emailAlertService.sendTargetPriceAlert;

    runPriceChecks = createPriceCheckService({
      supabase: adminClient,
      scrapeProduct,
      sendPriceDropAlert,
      sendTargetPriceAlert,
      onProductError: dependencies.onPriceCheckProductError,
      onPriceDropAlertError: dependencies.onPriceDropAlertError,
      onTargetPriceAlertError: dependencies.onTargetPriceAlertError,
      batchSize: dependencies.priceCheckBatchSize,
    }).runPriceChecks;
  }

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        callback(null, origin === config.clientUrl ? config.clientUrl : false);
      },
    }),
  );
  app.use(express.json({ limit: "10kb" }));
  app.use("/api", healthRouter);
  app.use(
    "/api/cron",
    createCronRouter({
      cronSecret: config.cronSecret,
      runPriceChecks,
      onBackgroundError: dependencies.onPriceCheckError,
    }),
  );
  app.use(
    "/api/products",
    createProductsRouter({
      authenticate,
      scrapeProduct,
      validateUrl: dependencies.validateUrl,
      maxAdditions: dependencies.maxProductAdditions,
      windowMs: dependencies.productAdditionWindowMs,
    }),
  );
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
