import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

// Credential bytes stay outside adapter previews, acknowledgements and history.
export function sealPosCredentials(key:Buffer,integrationId:string,provider:string,credentials:Record<string,string>) {
  const serialized=Buffer.from(JSON.stringify(credentials));
  if(key.length!==32||serialized.length>4096) throw new Error('Invalid POS credential envelope');
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(Buffer.from('krapiva-pos-v1:'+integrationId.toLowerCase()+':'+provider));
  const content=Buffer.concat([cipher.update(serialized),cipher.final()]);
  return Buffer.concat([Buffer.from([1]),nonce,cipher.getAuthTag(),content]);
}

export function openPosCredentials(key:Buffer,integrationId:string,provider:string,envelope:Buffer):Record<string,string> {
  if(key.length!==32||envelope.length<29||envelope.length>4125||envelope[0]!==1)
    throw new Error('Invalid POS credential envelope');
  const decipher=createDecipheriv('aes-256-gcm',key,envelope.subarray(1,13));
  decipher.setAAD(Buffer.from('krapiva-pos-v1:'+integrationId.toLowerCase()+':'+provider));
  decipher.setAuthTag(envelope.subarray(13,29));
  const content=Buffer.concat([decipher.update(envelope.subarray(29)),decipher.final()]).toString('utf8');
  return JSON.parse(content) as Record<string,string>;
}
