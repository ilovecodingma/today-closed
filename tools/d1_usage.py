"""D1 읽기량 확인: 계정 전체가 하루 500만 rows_read(무료 한도, UTC 0시 초기화)를 같이 쓴다.

  python -X utf8 tools/d1_usage.py                 # 최근 4일 DB별 합계 + 오늘 시간별 + 오늘 쿼리 상위
  python -X utf8 tools/d1_usage.py --since 2026-12-22T20:24:00Z   # 그 시각 이후 쿼리별(배포 전후 비교)

토큰은 ~/remote_login/cf_token.py 가 준다(출력하지 않음). 분석 API 는 몇 분 늦게 잡히고, 너무 자주 부르면 막힌다.
"""
import os, sys, json, datetime, urllib.request, urllib.error
sys.path.insert(0, os.path.expanduser('~/remote_login'))
import cf_token

ACC, TOK = cf_token.get()
H = {'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json', 'User-Agent': 'wrangler/4.40.0'}
LIMIT = 5_000_000


def call(url, body=None):
    req = urllib.request.Request(url, data=(json.dumps(body).encode() if body else None), headers=H)
    try:
        return json.load(urllib.request.urlopen(req, timeout=40))
    except urllib.error.HTTPError as e:
        return {'http_error': e.code, 'body': e.read().decode('utf-8', 'replace')[:400]}


def gql(query, variables):
    r = call('https://api.cloudflare.com/client/v4/graphql', {'query': query, 'variables': variables})
    if r.get('errors') or r.get('http_error'):
        print('ERR', json.dumps(r.get('errors') or r, ensure_ascii=False)[:900])
    return (((r.get('data') or {}).get('viewer') or {}).get('accounts') or [{}])[0]


names = {d['uuid']: d['name'] for d in (call(f'https://api.cloudflare.com/client/v4/accounts/{ACC}/d1/database?per_page=50').get('result') or [])}
nm = lambda i: names.get(i, i[:8])
now = datetime.datetime.now(datetime.timezone.utc)
today = now.strftime('%Y-%m-%d')
print('UTC', now.strftime('%Y-%m-%d %H:%M'), '| 초기화까지', round((24 - now.hour - now.minute / 60), 1), '시간')

if '--since' in sys.argv:
    since = sys.argv[sys.argv.index('--since') + 1]
    a = gql('''query($acc:string!,$since:Time!){viewer{accounts(filter:{accountTag:$acc}){
 tot: d1AnalyticsAdaptiveGroups(limit:10, filter:{datetime_geq:$since}){sum{rowsRead readQueries rowsWritten} dimensions{databaseId}}
 top: d1QueriesAdaptiveGroups(limit:25, filter:{datetime_geq:$since}, orderBy:[sum_rowsRead_DESC]){count sum{rowsRead rowsReturned} dimensions{databaseId query}}
}}}''', {'acc': ACC, 'since': since})
    print('--- ', since, '이후 ---')
    for g in a.get('tot') or []:
        print(nm(g['dimensions']['databaseId']).ljust(14), g['sum'])
else:
    frm = (now - datetime.timedelta(days=4)).strftime('%Y-%m-%d')
    a = gql('''query($acc:string!,$from:Date!,$to:Date!,$today:Date!){viewer{accounts(filter:{accountTag:$acc}){
 daily: d1AnalyticsAdaptiveGroups(limit:1000, filter:{date_geq:$from, date_leq:$to}){sum{readQueries rowsRead rowsWritten} dimensions{date databaseId}}
 hourly: d1AnalyticsAdaptiveGroups(limit:1000, filter:{date_geq:$today, date_leq:$to}){sum{rowsRead readQueries} dimensions{datetimeHour databaseId}}
 top: d1QueriesAdaptiveGroups(limit:25, filter:{date_geq:$today, date_leq:$to}, orderBy:[sum_rowsRead_DESC]){count sum{rowsRead rowsReturned} dimensions{databaseId query}}
}}}''', {'acc': ACC, 'from': frm, 'to': today, 'today': today})
    print('--- 일별 rows_read (UTC 날짜) ---')
    tot = {}
    for g in sorted(a.get('daily') or [], key=lambda g: (g['dimensions']['date'], g['dimensions']['databaseId'])):
        d, s = g['dimensions'], g['sum']
        tot[d['date']] = tot.get(d['date'], 0) + s['rowsRead']
        print(d['date'], nm(d['databaseId']).ljust(14), 'rowsRead', str(s['rowsRead']).rjust(9), 'readQ', str(s['readQueries']).rjust(7), 'rowsWritten', s['rowsWritten'])
    for d, v in sorted(tot.items()):
        print(d, '합계', str(v).rjust(9), f'= 한도의 {v * 100 // LIMIT}%')
    print('--- 오늘 시간별 (UTC 시) ---')
    hh = {}
    for g in a.get('hourly') or []:
        d = g['dimensions']
        hh.setdefault(d['datetimeHour'][11:13], {})[nm(d['databaseId'])] = g['sum']['rowsRead']
    for k in sorted(hh):
        print(k, hh[k])
print('--- 쿼리 상위 (rows_read 순) ---')
for g in a.get('top') or []:
    d, s, n = g['dimensions'], g['sum'], g['count']
    print(nm(d['databaseId']).ljust(12), 'rows', str(s['rowsRead']).rjust(8), 'n', str(n).rjust(6), '회당', str(round(s['rowsRead'] / max(n, 1), 1)).rjust(7), '|', ' '.join(d['query'].split())[:150])
