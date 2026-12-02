import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const requireBackend = createRequire(new URL('../backend/package.json',import.meta.url));
const sharp = requireBackend('sharp');
const base = new URL('../assets/pets/rigs/',import.meta.url);
const output = new URL('../backend/admin/pet-preview/',import.meta.url);
const pets = ['starter_hop','starter_cap','starter_bottle','starter_nettle','starter_tap'];
const manifest = {};
const previews = {};
const motion=JSON.parse(await readFile(new URL('../assets/pets/motion.json',import.meta.url),'utf8'));
const previewClips=['greet','react','look','stretch','yawn','adjust_clothes','adjust_hat','eat'];
await mkdir(output,{recursive:true});
for (const pet of pets) {
  const path = new URL(pet+'/',base);
  const rig = JSON.parse(await readFile(new URL('rig.json',path),'utf8'));
  const layers = [];
  for (const [name,layer] of Object.entries(rig.layers)) {
    const src = pet+'-'+name+'.webp';
    const original=await readFile(new URL(layer.src,path));
    const preview=await sharp(original).resize({width:Math.round(layer.size[0]/3)}).webp({quality:83}).toBuffer();
    await writeFile(new URL(src,output),preview);
    layers.push({src,offset:layer.offset,size:layer.size,depth:layer.depth});
  }
  const clips={...motion,...rig.clips};
  previews[pet]={pivot:rig.bones.root.pivot,clips:Object.fromEntries(previewClips.map(name=>[name,{
    duration:clips[name].duration, keys:clips[name].tracks?.root??[],
  }]))};
  manifest[pet] = {name:rig.name,canvas:rig.canvas,layers,anchors:rig.anchors};
}
await writeFile(new URL('rigs.json',output),JSON.stringify(manifest)+'\n');
await writeFile(new URL('motions.json',output),JSON.stringify(previews)+'\n');
