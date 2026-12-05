import {runCatalogEnrichment} from "./catalog/enrichment.js";
import {accountMailer} from "./mail/accounts.js";
import {runBusinessReports} from "./business/reports.js";
import {runScheduledPublications} from "./business/scheduling.js";
import {databaseConfig} from "./db/config.js";
import {MediaService} from "./media/service.js";
import {FileStorage} from "./media/storage.js";
import { createPool } from "./db/pool.js";
import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
async function main() {
  const config = readConfig();
  const database=databaseConfig();
  const pool = createPool(database.url,database.max);
  const storage=new FileStorage(process.env.MEDIA_ROOT ?? "../work/media");
  await storage.initialize();
  const mailer=accountMailer({...process.env,NODE_ENV:config.environment});
  const app = buildApp(config,pool,new MediaService(pool,storage),mailer);
  pool.on("error",()=>app.log.error("database connection lost"));
  let scheduledWork:Promise<void>|undefined;
  let scheduleTimer:ReturnType<typeof setInterval>|undefined;
  const tick=()=>{
    if(scheduledWork) return;
    const allowTest=config.environment!=="production";
    scheduledWork=Promise.allSettled([
      config.businessOrigin ? runScheduledPublications(pool,allowTest) : Promise.resolve(),
      config.businessOrigin ? runBusinessReports(pool,mailer,allowTest) : Promise.resolve(),
      runCatalogEnrichment(pool),
    ])
      .then(([publications,reports,enrichment])=>{
        if(publications.status==="rejected") app.log.error("scheduled publications failed");
        if(reports.status==="rejected") app.log.error("business reports failed");
        if(enrichment.status==="rejected") app.log.error("catalog enrichment could not poll queue");
      }).finally(()=>{scheduledWork=undefined;});
  };
  app.addHook("onClose",async()=>{
    clearInterval(scheduleTimer);
    await scheduledWork;
    mailer.close();
    await pool.end();
  });
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => process.exit(1), 10_000).unref();
    try { await app.close(); app.log.info("server stopped"); }
    catch { process.exitCode = 1; }
    finally { clearTimeout(deadline); }
  };
  process.once("SIGINT", () => { void stop(); });
  process.once("SIGTERM", () => { void stop(); });
  try {
    await app.listen({ host: config.host, port: config.port });
    tick();
    scheduleTimer=setInterval(tick,30_000).unref();
  }
  catch { await app.close(); throw new Error("Server failed to start"); }
}
main().catch(() => {
  // Do not print environment values in failure diagnostics.
  console.error("Backend startup failed; check HOST, PORT, NODE_ENV, LOG_LEVEL and DATABASE_URL");
  process.exitCode = 1;
});
