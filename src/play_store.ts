import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claim, uid, type Context, type Input, type Rng } from './play.ts';
import * as tavern from './tavern.ts';
import * as trpg from './trpg.ts';

export type App = 'tavern' | 'trpg';
type States = { tavern:tavern.TavernState; trpg:trpg.TrpgState };

// Both instances of a shared city must read the same invitations and reserve quotas atomically.
// Reads never create a directory, acquire a write lock or consume feedback.
export class PlayStore {
  constructor(private readonly root: string, readonly ctx: Context) {}

  private path(app: App) { return join(this.root,app + '.json'); }

  private read<A extends App>(app: A): States[A] {
    const path = this.path(app);
    if (existsSync(path)) return JSON.parse(readFileSync(path,'utf8'));
    return (app === 'tavern' ? tavern.createDefaultTavern() : trpg.createDefaultTrpg()) as States[A];
  }

  tavernSnapshot(cid = '') {
    return { cid:this.ctx.cid, names:this.ctx.names, ...tavern.snapshot(this.read('tavern'),this.ctx,cid) };
  }
  trpgSnapshot(cid = '') {
    return { cid:this.ctx.cid, names:this.ctx.names, ...trpg.snapshot(this.read('trpg'),this.ctx,cid) };
  }

  private lock(path: string) {
    mkdirSync(this.root,{ recursive:true });
    try { writeFileSync(path,String(process.pid),{ flag:'wx' }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (Date.now()-statSync(path).mtimeMs < 60000) throw Error('同城伙伴正在操作，请稍后再试');
      const pid = Number(readFileSync(path,'utf8'));
      if (Number.isInteger(pid) && pid > 0) {
        let alive = true;
        try { process.kill(pid,0); }
        catch (e) { alive = (e as NodeJS.ErrnoException).code !== 'ESRCH'; }
        if (alive) throw Error('桌局仍在使用中');
      }
      rmSync(path);
      writeFileSync(path,String(process.pid),{ flag:'wx' });
    }
  }

  // No awaits or external calls between lock and rename. Failed actions discard their private copy.
  commit(app: App, action: string, p: Input = {}, rng?: Rng) {
    const path = this.path(app), lock = path + '.lock', tmp = path + '.' + uid() + '.tmp';
    this.lock(lock);
    let cover = '';
    try {
      const st = this.read(app);
      let result: unknown;
      if (action !== 'claim') {
        if (app === 'tavern') {
          result = tavern.runTavernAction(st as tavern.TavernState,this.ctx,action,p,(name,bytes) => {
            const file = join(this.root,name);
            writeFileSync(file,bytes,{ flag:'wx' });
            cover = file;
          });
        } else result = trpg.runTrpgAction(st as trpg.TrpgState,this.ctx,action,p,rng);
      }
      if (st.settings.emotion_link !== true) {
        for (const e of st.echoes) e.pending = false;
      }
      const jobs = claim(st,this.ctx);
      if (action === 'run_autonomy' && !(result as { acted:boolean }).acted && !jobs.length) return { result,jobs };
      writeFileSync(tmp,JSON.stringify(st),{ flag:'wx' });
      renameSync(tmp,path);
      return { result,jobs };
    } catch (error) {
      if (cover) rmSync(cover,{ force:true });
      throw error;
    } finally {
      rmSync(tmp,{ force:true });
      rmSync(lock,{ force:true });
    }
  }

  claimPending(app: App) {
    if (!this.read(app).echoes.some(e => e.cid === this.ctx.cid && e.pending)) return [];
    return this.commit(app,'claim').jobs;
  }
}
