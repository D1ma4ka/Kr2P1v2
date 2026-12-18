import {MediaService} from "../src/media/service.js";
import {FileStorage} from "../src/media/storage.js";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import SwaggerParser from '@apidevtools/swagger-parser';
import {buildApp} from '../src/app.js';
import {readConfig} from '../src/config.js';
import {createPool} from '../src/db/pool.js';
test('OpenAPI is valid and exactly matches registered HTTP schemas',async()=>{
 const pool=createPool('postgresql://unused@127.0.0.1/unused');
 const app=buildApp(readConfig({NODE_ENV:'test',LOG_LEVEL:'silent'}),pool,new MediaService(pool,new FileStorage('../work/media')));
 try {
  await app.ready();
  // A generated YAML file and the generator can both omit a live route.
  const paths=app.swagger().paths!;
  for(const path of ['/health/live','/health/ready','/v1/legal/documents','/v1/me/legal',
      '/v1/me','/v1/users','/v1/positions','/v1/me/catalog-filters','/v1/venues/{id}/menu']) {
   assert.ok(app.hasRoute({method:'GET',url:path.replace('{id}',':id')}),path);
   assert.ok(paths[path]?.get?.responses?.['200'],`missing GET ${path}`);
  }
  for(const operation of [paths['/v1/positions/facet-counts']?.post,paths['/v1/me/profile']?.patch,
      paths['/v1/venues/{id}/menu/draft']?.put]) {
   assert.ok(operation && 'requestBody' in operation && operation.requestBody);
  }
  assert.equal(await readFile('../docs/api/openapi.yaml','utf8'),app.swagger({yaml:true}));
  await SwaggerParser.validate('../docs/api/openapi.yaml');
 } finally {await app.close();await pool.end();}
});
