import hashlib, json, os, sys, time, urllib.request
SITE = os.environ.get('SITE_URL', 'https://today-closed.sung2011103.workers.dev')
KEY = os.environ.get('INGEST_KEY', '')
UA = 'TodayClosedBot/1.0 (+https://today-closed.sung2011103.workers.dev/about)'
try: sys.stdout.reconfigure(encoding='utf-8')
except Exception: pass

def sha(s, n=8): return hashlib.sha1(s.encode('utf-8')).hexdigest()[:n]

def post(op, rows=None, retries=3, **kw):
    body = json.dumps({'op': op, 'rows': rows or [], **kw}, ensure_ascii=False).encode('utf-8')
    err = None
    for i in range(retries):
        try:
            r = urllib.request.Request(SITE + '/api/ingest', data=body, headers={'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json', 'User-Agent': UA})
            return json.load(urllib.request.urlopen(r, timeout=60))
        except Exception as e:
            err = e; time.sleep(3 * (i + 1))
    raise RuntimeError(f'ingest {op} 실패: {err}')

def post_all(op, rows, size=40):
    tot = {'added': 0, 'changed': 0, 'unchanged': 0}
    for i in range(0, len(rows), size):
        r = post(op, rows[i:i + size])
        for k in tot: tot[k] += r.get(k, 0)
    return tot

def get_stats():
    r = urllib.request.Request(SITE + '/api/ingest', headers={'Authorization': 'Bearer ' + KEY, 'User-Agent': UA})
    return json.load(urllib.request.urlopen(r, timeout=60))
