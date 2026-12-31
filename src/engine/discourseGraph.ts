import type { SoilAtom } from './soilIr';
/**
 * Discourse topic graph: entities persist across paragraphs with
 * salience + gender/number dimensions. Pronouns, demonstratives and
 * relative placeholders resolve to the most salient matching entity;
 * possessive enclitics expand to their possessor; topic drift to
 * verb-shaped/garbage subjects is rejected. Growth stays unverified,
 * tier/provenance untouched — graph only repairs reference.
 */
export interface DiscourseEntity { key:string; gender:'f'|'m'|'u'; number:'sg'|'pl'|'du'|'u'; salience:number; first:number; last:number; mentions:number }
const PRON:Record<string,{g:'f'|'m'|'u';n:'sg'|'pl'|'du'}>={
 'هو':{g:'m',n:'sg'},'هي':{g:'f',n:'sg'},'هما':{g:'u',n:'du'},'هم':{g:'m',n:'pl'},'هن':{g:'f',n:'pl'},
 'هذا':{g:'m',n:'sg'},'هذه':{g:'f',n:'sg'},'ذلك':{g:'m',n:'sg'},'تلك':{g:'f',n:'sg'},
 'الذي':{g:'m',n:'sg'},'التي':{g:'f',n:'sg'},'اللذان':{g:'m',n:'du'},'اللتان':{g:'f',n:'du'},'الذين':{g:'m',n:'pl'},'اللاتي':{g:'f',n:'pl'},
 'it':{g:'u',n:'sg'},'this':{g:'u',n:'sg'},'that':{g:'u',n:'sg'},'they':{g:'u',n:'pl'},'them':{g:'u',n:'pl'},'these':{g:'u',n:'pl'},'those':{g:'u',n:'pl'},
};
export function entityDims(key:string):{gender:'f'|'m'|'u';number:'sg'|'pl'|'du'|'u'}{
 const head=key.split('_')[0].replace(/^ال/,'');
 if(/(ات)$/.test(head))return{gender:'f',number:'pl'};
 if(/(ون|ين)$/.test(head)&&head.length>4)return{gender:'m',number:'pl'};
 if(/(ان)$/.test(head)&&head.length>4)return{gender:'u',number:'du'};
 if(/(ة|اء)$/.test(head))return{gender:'f',number:'sg'};
 if(/s$/.test(head)&&!/ss$/.test(head)&&/^[a-z]+$/.test(head))return{gender:'u',number:'pl'};
 return{gender:'m',number:'sg'};
}
export const isEntityLike=(k:string):boolean=>!!k&&!PRON[k]&&!/^(و|ف)?[يتنأ][\u0621-\u064a]{2,}(ها|ه|هم)$/.test(k.split('_')[0])&&!/^(التي|الذي|هذا|هذه|ذلك|تلك|هو|هي)$/.test(k);
export class DiscourseGraph{
 entities=new Map<string,DiscourseEntity>(); topic=''; private tick=0;
 mention(key:string,role:'subject'|'object'|'topic'){
  if(!isEntityLike(key))return; this.tick++;
  const d=entityDims(key); const e=this.entities.get(key)??{key,gender:d.gender,number:d.number,salience:0,first:this.tick,last:this.tick,mentions:0};
  e.mentions++; e.last=this.tick;
  e.salience+= role==='topic'?5:role==='subject'?3:1;
  if(!this.topic&&role!=='object'){this.topic=key;e.salience+=5;}
  this.entities.set(key,e);
 }
 resolve(pron:string):string{
  const p=PRON[pron]; if(!p)return'';
  let best='';let bs=-1;
  for(const e of this.entities.values()){
   if(p.g!=='u'&&e.gender!=='u'&&e.gender!==p.g)continue;
   if(e.number!=='u'&&e.number!==p.n&&!(p.n==='sg'&&e.number==='pl'&&e.gender==='f'))continue;
   const score=e.salience-(this.tick-e.last)*0.15+(e.key===this.topic?4:0);
   if(score>bs){bs=score;best=e.key;}
  }
  return best||this.topic;
 }
}
const POSS=/^([\u0621-\u064a]{3,}?)(ها|هما|هم|هن|ه)$/;
/** Resolve reference in atoms in order; entities register as they
 *  appear, so later pronouns bind across sentences/paragraphs. */
export function resolveDiscourse(atoms:SoilAtom[]):SoilAtom[]{
 const g=new DiscourseGraph(); const out:SoilAtom[]=[];
 for(const a of atoms){
  // colon list without a contains-verb is enumeration, not containment
  if(a.predicate==='contains'&&a.provenance.claim.includes(':')&&!/تشمل|تضم|تحتوي|يشمل|يضم|يحتوي|contains|includes/i.test(a.provenance.claim))continue;
  const args=a.args.map((arg,idx)=>{
   if(PRON[arg]){const r=g.resolve(arg);return r||arg;}
   // possessive head: موطنها_الأصلي -> موطن_<topic>_الأصلي (possessor explicit)
   const parts=arg.split('_'); const m=parts[0].match(POSS);
   if(m&&g.topic&&(a.predicate==='is_a'||a.wazn==='ATTR_VALUE')&&!/^ال/.test(parts[0])&&m[1].length>=3&&!/(الله|وجه|شبه)$/.test(parts[0])){
     const pron=m[2]==='ها'?'هي':m[2]==='ه'?'هو':m[2]==='هم'?'هم':m[2]==='هن'?'هن':'هما';
     const poss=g.resolve(pron);
     if(poss&&poss!==arg)return [m[1],poss,...parts.slice(1)].join('_');
   }
   return arg;
  });
  const atom={...a,args};
  // register subject first (topic candidate), then objects
  if(args[0])g.mention(args[0],out.length===0?'topic':'subject');
  for(const o of args.slice(1))g.mention(o,'object');
  out.push(atom);
 }
 return out;
}
