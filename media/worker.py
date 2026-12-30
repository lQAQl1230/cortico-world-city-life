"""Coopanion private pipe. One process per active instance. No HTTP listener."""
import sys, json, sqlite3, threading, os, hashlib, time
from pathlib import Path
from datetime import datetime
from types import SimpleNamespace
from contextlib import contextmanager,closing
sys.path.insert(0,str(Path(__file__).resolve().parent))
from kit import local_books,public_catalog as catalog,novel,reading_review,book_watch,bookstores,reading_login,weread,book_reactions,digital_echo,listening,music_live

def emit(value):
    print(json.dumps(value,ensure_ascii=True,allow_nan=False),flush=True)

class Host:
    def __init__(self,path):
        self.data_dir=path
        path.mkdir(parents=True,exist_ok=True)
        self.db_path=path/'media.sqlite'
        self.storage=self.cloud_models=self
        self._mutation_thread_lock=threading.RLock()
        self.tz_name=''
        self.live=music_live.LiveMusic()
        self.listener=listening.Listening(self)
        with self._connect() as db:
            db.execute('CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT)')

    @contextmanager
    def _connect(self,immediate=False):
        with closing(sqlite3.connect(self.db_path)) as db,db:
            if immediate:db.execute('BEGIN IMMEDIATE')
            yield db

    def options(self,db):
        return self.get_setting('opt:'+self.cid,{},db)

    def get_setting(self,key,default,db=None):
        if key=='digital:v1:'+self.cid:return self.ctx
        if db is None:
            with self._connect() as conn:return self.get_setting(key,default,conn)
        row=db.execute('SELECT value FROM meta WHERE key=?',(key,)).fetchone()
        return json.loads(row[0]) if row else default

    def set_setting(self,key,value,transaction=None):
        if transaction is None:
            with self._connect(True) as conn:return self.set_setting(key,value,conn)
        transaction.execute('INSERT OR REPLACE INTO meta VALUES(?,?)',(key,json.dumps(value)))

    def load_profile(self,cid):
        if cid==self.cid:
            return SimpleNamespace(display_name=self.ctx['name'],character_id=cid,persona_summary=self.ctx['persona'])

    def list_profiles(self):return [self.load_profile(self.cid)]
    def get_current_block(self,*args):return None,SimpleNamespace(mood=self.ctx['mood']),None

    def send(self,action,data):
        emit(dict(callback=action,data=data))
        return json.loads(input())['value']

    def sync(self,role,prompt,cancelled,system,expected,**kwargs):
        if cancelled() or not expected or self.ctx['model']!=expected:raise ValueError
        return json.dumps(self.send('model',dict(prompt=prompt,system=system)))

    def read_book(self,auto=False):
        cid=self.cid
        ctx=self.ctx
        stamp=ctx['now']
        day=ctx['day']
        slot=ctx['slot']
        if not ctx['enabled'] or ctx['busy'] or (auto and not slot):return {}
        with self._connect(True) as db:
            s=self.options(db)
            if not s.get('novel_auto') or (auto and s.get('last')==slot):return {}
            if day<s.get('day',''):return {}
            if s.get('day')!=day:s.update(day=day,count=0)
            if s['count']>=2:return {}
            q=catalog.pending(db,cid) if ctx['online'] and s.get('novel_fetch_public') else None
            result=None
            if not q or s.get('lastKind')!='local':
                result=local_books.next_page(db,self.db_path.with_name('local_books.sqlite'),cid,ctx['interests'],ctx['persona'],stamp)
            if not result and not q and ctx['online'] and s.get('novel_fetch_public'):
                s.setdefault('fetched_urls',[])
                source=catalog.pick(s,cid,ctx['interests'],ctx['persona'],day,{})
                if source:
                    bid,title,url=source
                    try:parts=novel.public_parts(url)
                    except (OSError,ValueError):parts=[]
                    if not parts:
                        s.setdefault('book_failed',{})[bid]=day
                        self.set_setting('opt:'+cid,s,db)
                        return dict(error='书源暂不可用，未扣次数')
                    q=dict(key=bid,title=title,url=url,parts=parts,total=len(parts))
                    s['fetched_urls'].append(url)
            if not result and q:
                bid=q['key']
                part=q['parts'].pop(0)
                ch=novel.fetch_chapter(db,cid,bid,q['url'],q['title'],now_iso=stamp,downloaded_text=part)
                catalog.remember(db,cid,q)
                novel.mark_read(db,cid,bid,ch['index'],now_iso=stamp)
                result=dict(book_id=bid,chapter_index=ch['index'],local=False)
                s['publicLast']=dict(title=q['title'],page=q['total']-len(q['parts']),total=q['total'],excerpt=part[:64],text=part[:12000])
            if not result:return {}
            s.update(count=s['count']+1,last=slot or s.get('last',''),lastKind='local' if result.get('local') else 'public')
            self.set_setting('opt:'+cid,s,db)
            job=None
            if result.pop('_echo',False):
                job=digital_echo.reserve(db,cid,ctx,'reading',result['book_id'],datetime.fromisoformat(stamp))
        if job:digital_echo.deliver(self,(*job,result['book_id']))
        reading_review.reflect(self,cid,result,stamp,None)
        return dict(acted=True)

    def run(self,ctx,a):
        self.ctx=ctx
        self.cid=cid=ctx['id']
        op=a['op']
        a['cid']=cid
        path=self.db_path.with_name('local_books.sqlite')
        if op=='presence':
            from kit.presence import foreground
            return dict(category=foreground())
        if op=='music':
            if a['mode']=='probe':
                player=a['source']
                if player not in music_live.PLAYERS:raise ValueError
                return music_live.presence(player)
            if a['mode'] not in ('start','stop','pulse','like','prefs'):raise ValueError
            a['group']=False
            out=self.listener.request(a,self.live)
            for k in ('pid','peak','sampled'):out.get('snapshot',{}).pop(k,None)
            return out
        if op=='tick':
            if not ctx['enabled']:return {}
            if ctx['online'] and self.get_setting(bookstores.KEY+cid,[]):
                book_watch.check(self,cid)
            return self.read_book(True)
        if op=='read':return self.read_book()
        if op=='options':
            with self._connect(True) as db:
                s=self.options(db)
                if a['field'] not in ('novel_auto','novel_fetch_public') or type(a['value'])!=bool:raise ValueError
                s[a['field']]=a['value']
                self.set_setting('opt:'+cid,s,db)
            return {}
        if op=='review':
            a['op']=a['action']
            return reading_review.configure(self,cid,a)
        if op=='library':
            a['op']=a['action']
            return local_books.library(path,a)
        if op=='window':return reading_login.open_window(self,a)
        if op in ('wxShelf','wxStatus'):return weread.lookup(self,a)
        if op=='state':
            with self._connect() as db:
                s=self.options(db)
            return dict(enabled=ctx['enabled'],online=ctx['online'],today=s.get('count',0) if s.get('day')==ctx['day'] else 0,
                auto=s.get('novel_auto',False),public=s.get('novel_fetch_public',False),latest=s.get('publicLast'),
                books=local_books.library(path,dict(op='list',cid=cid)),catalog=catalog.CATALOG,
                reviews=reading_review.configure(self,cid,dict(op='list')),store=bookstores.lookup(self,dict(op='list',cid=cid)))
        if op in ('batch','check','track','untrack','ack','save','remove','discover','list'):
            return bookstores.lookup(self,a)
        if op=='forget':
            with self._connect(True) as db:
                local_books.revoke_all(db,path,cid)
                novel.clear_all(db,cid)
                catalog.remember(db,cid)
                prev=self.options(db)
                self.set_setting('opt:'+cid,{k:v for k,v in prev.items() if k in ('count','day','last')},db)
                for key in (bookstores.KEY,'listen:v1:'):
                    db.execute('DELETE FROM meta WHERE key=?',(key+cid,))
            self.listener.clear()
            return {}
        raise ValueError

if __name__=='__main__':
    host=Host(Path(sys.argv[1]))
    for line in sys.stdin:
        try:
            req=json.loads(line)
            emit(dict(result=host.run(req['ctx'],req['args'])))
        except Exception as exc:
            emit(dict(failed=type(exc).__name__))
        finally:
            req=line=None
