import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

export type Echo = (kind:'focus_companion'|'game_companion'|'open_read'|'drawing'|'creator')=>void;

// Commit a fresh draft synchronously. Never retain a draft across network calls.
export class DeviceStore<T extends object> {
  readonly dir:string;
  private file:string;
  constructor(root:string,owner:string,app:string,private defaults:()=>T){
    if(!/^[a-f0-9]{64}$/.test(owner))throw Error('无效伙伴');
    this.dir=join(root,'devices',owner,app);
    this.file=join(this.dir,'state.json');
  }
  read():T{
    return Object.assign(this.defaults(),existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):{});
  }
  save(state:T){
    mkdirSync(this.dir,{recursive:true});
    const tmp=join(this.dir,randomUUID()+'.tmp');
    writeFileSync(tmp,JSON.stringify(state));
    renameSync(tmp,this.file);
  }
}

export function limit(value:unknown){
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw Error('请填写非负整数');
  return value;
}
