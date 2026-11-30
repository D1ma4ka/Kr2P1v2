import {ApiError} from '../http/errors.js';
import {networkForLink,networks} from '../profiles/social-links.js';
import {nullableText} from '../http/schemas.js';

export const operatingStates=['unknown','open','temporary_closed','closed'] as const;
export type OperatingState=typeof operatingStates[number];
export type DirectoryLinks=Partial<Record<typeof networks[number],string|null>>;
export const directoryLinkFields={type:'object',additionalProperties:false,
 properties:Object.fromEntries(networks.map(network=>[network,nullableText(500)]))};

export function directoryLinks(links:DirectoryLinks):DirectoryLinks {
 const result:DirectoryLinks={};
 for(const network of networks) {
  const url=links[network]?.trim();
  if(!url) continue;
  if(networkForLink(url)!==network) throw new ApiError(422,'INVALID_SOCIAL_LINK','Проверьте адрес и название социальной сети');
  result[network]=url;
 }
 return result;
}
