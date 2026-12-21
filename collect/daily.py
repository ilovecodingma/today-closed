"""매일: 만료·오류 점검 + 신규/변경 URL IndexNow 통지."""
import datetime, re, sys, json, urllib.request
from common import *
SITEMAP = SITE + '/sitemap.xml'

def indexnow(urls, key):
    if not urls: return 0
    body = json.dumps({'host': SITE.split('//')[1], 'key': key, 'keyLocation': f'{SITE}/{key}.txt', 'urlList': urls[:9000]}).encode()
    r = urllib.request.Request('https://api.indexnow.org/IndexNow', data=body, headers={'Content-Type': 'application/json; charset=utf-8', 'User-Agent': UA})
    try: return urllib.request.urlopen(r, timeout=60).status
    except urllib.error.HTTPError as e: return e.code

def job_daily():
    st = get_stats()
    now = datetime.datetime.now(datetime.timezone.utc)
    problems = []
    for c in st['cats']:
        old = datetime.datetime.fromisoformat(c['newest'].replace('Z', '+00:00'))
        if (now - old).total_seconds() > 36 * 3600: problems.append(f"{c['cat']} 최신 확인이 {int((now-old).total_seconds()/3600)}시간 전")
    w = st['waste']
    if w and w['oldest']:
        o = datetime.datetime.fromisoformat(w['oldest'].replace('Z', '+00:00'))
        if (now - o).total_seconds() > 5 * 86400: problems.append('배출정보 5일 이상 미갱신 행 존재')
    fails = [r for r in st['runs'][:12] if not r['ok']]
    if len(fails) >= 4: problems.append(f'최근 실행 {len(fails)}건 실패')
    key = os.environ.get('INDEXNOW_KEY', '')
    n = 0
    if key:
        xml = urllib.request.urlopen(urllib.request.Request(SITEMAP, headers={'User-Agent': UA}), timeout=60).read().decode()
        yday = (now - datetime.timedelta(days=2)).strftime('%Y-%m-%d')
        urls = [m[0].replace('&amp;', '&') for m in re.findall(r'<loc>([^<]+)</loc>(?:<lastmod>([^<]+)</lastmod>)?', xml) if m[1] >= yday or m[0] == SITE + '/']
        # lastmod 없는 목록/허브 페이지는 매일 넣지 않고, 처음엔 전체를 한 번 통지
        if os.environ.get('INDEXNOW_ALL'): urls = [m.replace('&amp;', '&') for m in re.findall(r'<loc>([^<]+)</loc>', xml)]
        code = indexnow(urls, key); n = len(urls)
        post('run', job='indexnow', ok=code in (200, 202), count=n, detail=f'HTTP {code}')
    post('prune')
    if problems:
        raise RuntimeError('; '.join(problems))
    return n, 'ok: 갱신 지연·실패 없음' + (f', IndexNow {n}건' if key else '')

if __name__ == '__main__':
    from facilities import run
    sys.exit(run('daily-check', job_daily))
