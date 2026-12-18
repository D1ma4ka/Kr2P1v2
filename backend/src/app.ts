import {businessRoutes} from './business/routes.js';
import {adminRoutes} from './admin/routes.js';
import {guardClient,platformState} from './admin/platform-settings.js';
import {clientSettingsRoutes} from './admin/platform-routes.js';
import {trackPlatformMeasurements} from './admin/measurements.js';
import {publicDocuments} from './legal/documents.js';
import {databaseReady} from "./db/readiness.js";
import type { MediaService } from "./media/service.js";
import swagger from "@fastify/swagger";
import type pg from "pg";
import { foundationRoutes } from "./http/routes.js";
import { ApiError } from "./http/errors.js";
import { errors, object } from "./http/schemas.js";
import Fastify, { LogController } from "fastify";
import type { Config } from "./config.js";
import {accountRoutes} from './identity/routes.js';
import {accountMailer, type AccountMailer} from './mail/accounts.js';
export function buildApp(config: Config, pool?: pg.Pool, media?: MediaService, mail?:AccountMailer) {
  const app = Fastify({
    logger: { level: config.logLevel,
      redact: ["req.headers.authorization", "req.headers.cookie", "res.headers.set-cookie"] },
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: config.trustedProxyIp ?? false,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
    bodyLimit: 16 * 1024,
    requestTimeout: 10_000,
    connectionTimeout: 10_000,
    keepAliveTimeout: 5_000,
  });
  app.register(swagger,{openapi:{openapi:"3.0.3",info:{title:"KraPiva API",version:"1.0.0"},
    servers:[{url:"/"}],components:{securitySchemes:{bearerAuth:{type:"http",scheme:"bearer"}}}}});
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
    reply.header("permissions-policy", "camera=(), geolocation=(), microphone=()");
    reply.header("cache-control", "no-store");
    if (config.environment === "production") reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
    return payload;
  });
  app.addHook("onResponse", async (request, reply) => {
    const route = request.routeOptions.url ?? "unmatched";
    app.log.info({ requestId: request.id, method: request.method,
      route, statusCode: reply.statusCode,
      durationMs: route === "/v1/positions" ? Math.round(reply.elapsedTime) : undefined }, "request completed");
  });
  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: { code: "NOT_FOUND", message: "Ресурс не найден" } });
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      if (error.statusCode === 429) reply.header("retry-after","60");
      return reply.code(error.statusCode).send({error:{code:error.code,message:error.message}});
    }
    if (error && typeof error === 'object' && 'code' in error &&
      ['55P03','57014','53300','57P01','ECONNREFUSED'].includes(String(error.code)))
      return reply.code(503).send({error:{code:'UNAVAILABLE',message:'Сервис временно недоступен'}});
    const candidate = error !== null && typeof error === "object" && "statusCode" in error
      ? error.statusCode : undefined;
    const status = typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 400 && candidate < 500
      ? candidate : 500;
    // No raw request bodies, query strings, credentials or exception messages in logs.
    app.log.error({ requestId: request.id, statusCode: status }, "request failed");
    return reply.code(status).send({ error: {
      code: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST",
      message: status === 500 ? "Внутренняя ошибка сервера" : "Некорректный запрос" } });
  });
  // Register after Swagger has installed its onRoute hook, including without a DB.
  app.register(async publicApi => {
    publicApi.get("/health/live", { schema: { response: { 200: {
      type: "object", additionalProperties: false, required: ["status"],
      properties: { status: { type: "string", const: "ok" } } } } } }, async () => ({ status: "ok" }));
    publicDocuments(publicApi,config.approvedLegalVersion);
  });
  if (pool) {
    const measurements=trackPlatformMeasurements(app,pool);
    const maintenanceExceptions = new Set(['/v1/auth/deletion-request','/v1/me/deletion-request',
      '/v1/auth/login','/v1/auth/refresh','/v1/auth/forgot-password','/v1/auth/reset-password',
      '/v1/auth/reset-password-code','/v1/session','/v1/client-settings','/v1/me/platform-announcements']);
    app.addHook('onRequest', async (request, reply) => {
      const route = request.routeOptions.url;
      if (!route?.startsWith('/v1/') || maintenanceExceptions.has(route)) return;
      const platform = await platformState(pool);
      if (platform.maintenance) {
        reply.header('Retry-After', '300');
        throw new ApiError(503, 'MAINTENANCE', 'Идут технические работы. Повторите немного позже');
      }
      guardClient(route,request.headers['x-krapiva-version-code'],platform);
    });
    const sender=mail??accountMailer({...process.env,NODE_ENV:config.environment});
    if(!mail) app.addHook('onClose',async()=>sender.close());
    const admin = config.admin;
    if (admin) app.register(async panel => adminRoutes(panel,admin,pool,sender,media,config.environment!=='production',measurements.flush,config.businessTestPlans===true));
    const businessOrigin=config.businessOrigin;
    if(businessOrigin) app.register(async web=>businessRoutes(web,pool,sender,businessOrigin,config.environment!=='production',media));
    app.register(async auth=>accountRoutes(auth,pool,sender));
    app.register(async api => {
      api.get("/health/ready",{schema:{response:{...errors,200:object({status:{type:'string',enum:['ready']}})}}},async()=>{
        try {
          await databaseReady(pool);
          if(media) await media.ready();
        }
        catch { throw new ApiError(503,"UNAVAILABLE","Зависимости сервера недоступны"); }
        return {status:"ready"};
      });
      api.register(async secured => foundationRoutes(secured,pool,media,config.environment,config.approvedLegalVersion));
    });
    app.register(async settings=>clientSettingsRoutes(settings,pool));
  }
  return app;
}
