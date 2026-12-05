import {readAdminConfig, type AdminConfig} from "./admin/config.js";
import { isIP } from "node:net";
const levels = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof levels)[number];
export interface Config {
  host: string; port: number;
  environment: "development" | "test" | "production";
  logLevel: LogLevel;
  trustedProxyIp?: string;
  approvedLegalVersion?: string;
  admin?: AdminConfig;
  businessOrigin?: string;
  businessTestPlans?: boolean;
}
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const host = env.HOST ?? "127.0.0.1";
  if (host !== "localhost" && !isIP(host)) throw new Error("HOST must be an IP address or localhost");
  const portText = env.PORT ?? "3000";
  if (!/^\d+$/.test(portText)) throw new Error("PORT must be an integer between 1 and 65535");
  const port = Number(portText);
  if (port < 1 || port > 65535) throw new Error("PORT must be between 1 and 65535");
  const environment = env.NODE_ENV ?? "development";
  if (environment !== "development" && environment !== "test" && environment !== "production") {
    throw new Error("NODE_ENV must be development, test or production");
  }
  const logLevel = env.LOG_LEVEL ?? "info";
  if (!levels.includes(logLevel as LogLevel)) throw new Error("LOG_LEVEL is invalid");
  const trustedProxyIp = env.KRAPIVA_TRUSTED_PROXY_IP;
  if (trustedProxyIp && !isIP(trustedProxyIp)) throw new Error("KRAPIVA_TRUSTED_PROXY_IP must be a single IP address");
  const admin = readAdminConfig(env, environment === "production");
  const businessOrigin=env.KRAPIVA_BUSINESS_ORIGIN;
  if(businessOrigin) {
    const url=new URL(businessOrigin);
    if(url.origin!==businessOrigin || (url.protocol!=='https:' &&
      (environment==='production'||url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname))))
      throw new Error('Business requires an HTTPS origin or a local loopback');
  }
  const businessTestPlans=env.KRAPIVA_BUSINESS_TEST_PLANS==='1' && environment!=='production' && admin?.current.stage!=='production';
  return { host, port, environment, ...(businessTestPlans?{businessTestPlans}:{}), ...(businessOrigin?{businessOrigin}:{}), ...(admin ? {admin} : {}), ...(env.KRAPIVA_APPROVED_LEGAL_VERSION ? {approvedLegalVersion:env.KRAPIVA_APPROVED_LEGAL_VERSION}:{}), logLevel: logLevel as LogLevel, ...(trustedProxyIp ? {trustedProxyIp} : {}) };
}
