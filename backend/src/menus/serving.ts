type Portion = {volumeMl:number|null; servingFormat:string|null};

// Some legacy imports stored both a quantity and a method in serving_format.
// Only split unambiguous whole millilitres. Keep drafts and conflicting source values intact.
export function servingParts({volumeMl,servingFormat}: Portion): Portion {
 const raw={volumeMl,servingFormat};
 if (!servingFormat) return raw;
 const match=/^(\d{1,6})(?:[.,](\d{1,3}))?\s*(ml|мл|l|л)(?:\s+(?:·\s*)?(.+))?$/iu.exec(servingFormat.trim());
 if (!match) return raw;
 const fraction=(match[2]??'').padEnd(3,'0');
 const litres=/^[lл]$/iu.test(match[3]!);
 if (!litres && Number(fraction)!==0) return raw;
 const ml=litres ? Number(match[1])*1000+Number(fraction) : Number(match[1]);
 if (ml<1 || ml>100000 || (volumeMl!==null && volumeMl!==ml)) return raw;
 return {volumeMl:ml,servingFormat:match[4]?.trim()||null};
}
