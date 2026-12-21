"""공공데이터포털 표준데이터(키 불필요 다운로드 경로) 전체 내려받기."""
import json, sys, time, urllib.request, urllib.parse
UA = {'User-Agent': 'Mozilla/5.0', 'X-Requested-With': 'XMLHttpRequest'}
def _get(url, tries=3):
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90).read()
        except Exception as e:
            err = e; time.sleep(2 * (i + 1))
    raise RuntimeError(f'{url}: {err}')
def fetch(pk, limit=None):
    UA['Referer'] = f'https://www.data.go.kr/data/{pk}/standard.do'
    h = json.loads(_get(f'https://www.data.go.kr/download/columList.json?pk={pk}&ext=JSON'))
    vo = h['tableVO']; total = h['totalCount']
    per = 5000; rows = []
    for page in range(1, (total + per - 1) // per + 1):
        q = urllib.parse.urlencode([('colNmList', c) for c in vo['colNmList']] + [('totalCount', total), ('svcTableNm', vo['svcTableNm']), ('perPage', per), ('page', page)])
        rows += json.loads(_get('https://www.data.go.kr/download/standard.json?' + q))
        if limit and len(rows) >= limit: break
    return h['fileName'], total, rows
if __name__ == '__main__':
    pk = sys.argv[1]
    name, total, rows = fetch(pk, int(sys.argv[2]) if len(sys.argv) > 2 else None)
    print(name, total, len(rows))
    if rows: print(json.dumps(rows[0], ensure_ascii=False)[:900])
    json.dump(rows, open(f'C:/Users/k/Desktop/정보서비스/data/raw_{pk}.json', 'w', encoding='utf-8'), ensure_ascii=False)
