import {createHash} from 'node:crypto';
import {classify, normalize} from '../nearby-finds/styles.js';

const titles:Record<string,string>={
 'hoppy-ales':'IPA и родственные хмелевые эли', 'belgian-ales':'Бельгийские эли',
 'dark-ales':'Стауты и портеры', 'sour-ales':'Кислые стили',
};

// Use the same aliases as the menu. Preserve other named directory groups
// without interpreting an arbitrary standalone style as a new family.
export function styleFamily(name:string) {
 const prefix=name.includes(' - ')?name.split(' - ')[0]!.trim():'';
 const known=classify(name)?.family??classify(prefix)?.family;
 if(known) return {familyKey:known,familyTitle:titles[known]!};
 if(!prefix) return {familyKey:'other',familyTitle:'Другие стили'};
 const key=createHash('sha256').update(normalize(prefix)).digest('hex').slice(0,24);
 return {familyKey:'group-'+key,familyTitle:prefix};
}
