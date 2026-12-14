"""Aggregate counters only. Shared by both map servers."""
import base64, datetime as dt, hashlib, hmac, json, math, os, re, secrets, threading, time
from collections import defaultdict, deque
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
SITE = 'nepal' if (ROOT/'server.mjs').exists() else 'thailand'
KEY = secrets.token_bytes(32)
LOCK = threading.Lock()
FAILURES = deque()
READY = False
TABLE = 'flymap_stats_v1'
# bucket -1 counts page opens. Other buckets hold HyperLogLog maxima,
# sufficient to estimate the union across countries and UTC days.
DDL = f'CREATE TABLE IF NOT EXISTS {TABLE}(site TEXT,day TEXT,country TEXT,device TEXT,bucket INTEGER,value INTEGER NOT NULL,PRIMARY KEY(site,day,country,device,bucket))'

def sql(statement, args=()):
    host = os.environ['TURSO_DATABASE_URL'].replace('libsql://','https://').rstrip('/')
    if urlparse(host).scheme != 'https': raise ValueError('HTTPS required')
    params = [dict(type='integer',value=str(v)) if isinstance(v,int) else dict(type='text',value=v) for v in args]
    body = {'requests':[{'type':'execute','stmt':{'sql':statement,'args':params}},{'type':'close'}]}
    req = Request(host+'/v2/pipeline',json.dumps(body).encode(),{'Authorization':'Bearer '+os.environ['TURSO_AUTH_TOKEN'],'Content-Type':'application/json'})
    with urlopen(req,timeout=12) as r: result=json.load(r)['results'][0]
    if result['type']!='ok': raise ValueError('database unavailable')
    return [[c.get('value') for c in row] for row in result['response']['result']['rows']]

def ready():
    global READY
    if not READY:
        with LOCK:
            if not READY: sql(DDL); READY=True

def record(country, device, ident, unique_only=False):
    ready()
    day=dt.datetime.now(dt.timezone.utc).date().isoformat()
    head=f'INSERT INTO {TABLE}(site,day,country,device,bucket,value) VALUES (?,?,?,?,-1,1)'
    params=[SITE,day,country,device]
    if ident:
        bits=int.from_bytes(hashlib.sha256((SITE+ident).encode()).digest()[:8],'big')
        bucket=bits>>54;rank=55-(bits&((1<<54)-1)).bit_length()
        head+=',(?,?,?,?,?,?)';params.extend([SITE,day,country,device,bucket,rank])
    if unique_only:
        if not ident: return
        head=f'INSERT INTO {TABLE}(site,day,country,device,bucket,value) VALUES (?,?,?,?,?,?)'
        params=params[4:]
    sql(head+' ON CONFLICT(site,day,country,device,bucket) DO UPDATE SET value=CASE WHEN excluded.bucket=-1 THEN value+1 ELSE max(value,excluded.value) END',params)

def estimate(registers):
    m=1024;empty=m-len(registers)
    result=.7213/(1+1.079/m)*m*m/(empty+sum(2**-v for v in registers.values()))
    if empty and result<=2.5*m: result=-m*math.log(empty/m)
    return round(result)

def report(days):
    ready()
    today=dt.datetime.now(dt.timezone.utc).date();start=today-dt.timedelta(days=days-1)
    rows=sql(f'SELECT day,country,device,bucket,value FROM {TABLE} WHERE site=? AND day BETWEEN ? AND ?',(SITE,start.isoformat(),today.isoformat()))
    def group():return [0,{}]
    total=group(); countries=defaultdict(group);daily=defaultdict(group);devices=defaultdict(group)
    for day,c,d,b,v in rows:
        b,v=int(b),int(v)
        for obj in (total,countries[c],daily[day],devices[d]):
            if b==-1:obj[0]+=v
            else:obj[1][b]=max(obj[1].get(b,0),v)
    def fmt(g):return dict(opens=g[0],unique=estimate(g[1]))
    dates=[(start+dt.timedelta(days=i)).isoformat() for i in range(days)]
    return dict(total=fmt(total),devices={k:fmt(v) for k,v in devices.items()},countries={k:fmt(v) for k,v in countries.items()},daily={k:fmt(daily[k]) for k in dates})

def session(expires):
    return expires+'.'+hmac.new(KEY,expires.encode(),hashlib.sha256).hexdigest()

def handle(h):
    url=urlparse(h.path);path=url.path;post=h.command=='POST'
    if path not in ('/stat','/stat/data','/stat/login','/stat/logout','/visit','/preferences.js'):return False
    def send(code,body=b'',mime='text/plain',cookie=None):
        h.send_response(code);h.send_header('Content-Type',mime);h.send_header('Cache-Control','no-store');h.send_header('X-Robots-Tag','noindex, nofollow');h.send_header('Content-Length',str(len(body)))
        if cookie:h.send_header('Set-Cookie',cookie)
        h.end_headers();h.wfile.write(body)
        return True
    jar=SimpleCookie()
    try:jar.load(h.headers.get('Cookie',''))
    except Exception:pass
    token=jar['fly_admin'].value if 'fly_admin' in jar else ''
    exp=token.split('.')[0]
    authed=bool(re.fullmatch(r'[0-9]{10}',exp) and int(exp)>time.time() and hmac.compare_digest(session(exp),token))
    if post and (h.headers.get('Sec-Fetch-Site')=='cross-site' or (h.headers.get('Origin') and urlparse(h.headers['Origin']).netloc!=h.headers.get('Host'))):return send(403)
    try:
        if path=='/preferences.js' and not post:return send(200,(ROOT/'preferences.js').read_bytes(),'application/javascript')
        if path=='/stat' and not post:return send(200,(ROOT/('dashboard.html' if authed else 'stat_login.html')).read_bytes(),'text/html; charset=utf-8')
        if path=='/stat/data' and not post:
            if not authed:return send(401)
            days=parse_qs(url.query).get('days',['7'])[0]
            if days not in ('1','7','30'):return send(400)
            return send(200,json.dumps(report(int(days))).encode(),'application/json')
        if not post:return send(405)
        size=int(h.headers.get('Content-Length','0'))
        if not 0<=size<=2048:return send(413)
        body=h.rfile.read(size)
        if path=='/stat/logout':return send(204,cookie='fly_admin=; Max-Age=0; Path=/stat; Secure; HttpOnly; SameSite=Strict')
        if path=='/stat/login':
            with LOCK:
                now=time.monotonic()
                while FAILURES and FAILURES[0]<now-300:FAILURES.popleft()
                if len(FAILURES)>=12:return send(429)
                FAILURES.append(now)
            salt,verifier=os.environ['STAT_PASSWORD_HASH'].split(':')
            actual=hashlib.pbkdf2_hmac('sha256',body,bytes.fromhex(salt),600000).hex()
            if not hmac.compare_digest(actual,verifier):return send(401)
            with LOCK:FAILURES.clear()
            return send(204,cookie='fly_admin='+session(str(int(time.time())+3600))+'; Max-Age=3600; Path=/stat; Secure; HttpOnly; SameSite=Strict')
        if path=='/visit':
            value=json.loads(body)
            cc=h.headers.get('CF-IPCountry','').upper()
            cc=cc if re.fullmatch('[A-Z]{2}',cc) and cc!='XX' else 'Unknown'
            ident=value.get('id','')
            if not isinstance(ident,str) or (ident and not re.fullmatch('[a-f0-9]{32}',ident)):return send(400)
            device=value.get("device");record(cc,device if device in ("PC","Mac","Mobile") else "Unknown",ident,value.get("unique_only") is True);return send(204)
        return send(405)
    except (ValueError,KeyError,OSError,TypeError,AttributeError):return send(503)

if __name__=='__main__':
    from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
    import upper_wind
    class Local(BaseHTTPRequestHandler):
        def do_GET(self):
            wind = re.fullmatch(r'/upper-wind/(850|700|500|300|250|200)', self.path)
            if wind and self.command == 'GET':
                try:
                    body = upper_wind.grid(int(wind[1]))
                except (ValueError, OSError, KeyError):
                    self.send_error(503)
                    return
                self.send_response(200)
                self.send_header('Content-Type','application/json')
                self.send_header('Content-Length',str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if not handle(self):self.send_error(404)
        do_POST=do_GET
        def log_message(self,*args):pass
    ThreadingHTTPServer(('127.0.0.1',int(os.environ.get('STAT_LOCAL_PORT','18673'))),Local).serve_forever()
