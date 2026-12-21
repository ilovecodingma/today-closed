"""매주: GSC 검색 유입·수요 분석 → D1, 신규 수집 대상 추천."""
import datetime, json, os, sys, urllib.parse
from common import *

def gsc_session():
    from google.oauth2 import service_account
    from google.auth.transport.requests import AuthorizedSession
    raw = os.environ.get('GSC_SA_JSON')
    info = json.loads(raw) if raw else json.load(open(os.path.expanduser('~/.gsc_sa.json')))
    cred = service_account.Credentials.from_service_account_info(info, scopes=['https://www.googleapis.com/auth/webmasters.readonly'])
    return AuthorizedSession(cred)

BACKLOG = [
    ('지방행정인허가 수영장업·체육시설업(행안부)', '민간 포함 전국 수영장 확장. 지자체별 휴무 공지는 없음', 'pool'),
    ('도립·군립·지질공원 탐방로 통제(지자체·국립공원공단)', '국립공원 외 등산로 통제로 카테고리 ③ 확장', 'park'),
    ('전국 박물관·미술관 표준데이터(문체부) 휴관일', '공공시설 ① 확장, 휴관일 필드 존재', 'library'),
    ('전국 공중화장실·주차장 표준데이터', '수요 낮음 — 마지막', 'other'),
    ('산림청 등산로 입산통제 정보', '산불 기간 통제·재개방 수요 큼 (공식 API 키 필요)', 'park'),
    ('각 지자체 명절·공휴일 배출 일정 변경 공지', '카테고리 ② 임시 변경 확보(공지 페이지별 파서 필요)', 'waste'),
]

def job_weekly():
    s = gsc_session()
    site = SITE.rstrip('/') + '/'
    url = 'https://www.googleapis.com/webmasters/v3/sites/' + urllib.parse.quote(site, safe='') + '/searchAnalytics/query'
    end = datetime.date.today() - datetime.timedelta(days=2); start = end - datetime.timedelta(days=27)
    def q(dim, limit=200):
        r = s.post(url, json={'startDate': str(start), 'endDate': str(end), 'dimensions': [dim], 'rowLimit': limit})
        if r.status_code != 200: raise RuntimeError(f'GSC {r.status_code}: {r.text[:200]}')
        return r.json().get('rows', [])
    rows = []
    for r in q('date', 40): rows.append(dict(day=r['keys'][0], kind='total', key='all', clicks=r['clicks'], impressions=r['impressions'], position=r['position']))
    qs = q('query'); pg = q('page')
    day = str(end)
    for r in qs: rows.append(dict(day=day, kind='query', key=r['keys'][0][:120], clicks=r['clicks'], impressions=r['impressions'], position=r['position']))
    for r in pg: rows.append(dict(day=day, kind='page', key=r['keys'][0][:200], clicks=r['clicks'], impressions=r['impressions'], position=r['position']))
    for i in range(0, len(rows), 60): post('gsc', rows[i:i + 60])
    # 수요 분석: 카테고리·지역별 노출
    cat = {'library': 0, 'pool': 0, 'sports': 0, 'park': 0, 'waste': 0}
    for r in pg:
        for c in cat:
            if f'/{c}/' in r['keys'][0] or r['keys'][0].endswith(f'/{c}'): cat[c] += r['impressions']
    lines = [f'분석 기간 {start} ~ {end} (GSC)', f'페이지 노출 합계 — ' + ', '.join(f'{k} {v}' for k, v in cat.items()), '']
    if qs: lines += ['상위 검색어: ' + ', '.join(f"{r['keys'][0]}({int(r['impressions'])})" for r in qs[:8]), '']
    else: lines += ['아직 검색 노출 데이터 없음 — 신규 사이트 색인 대기 중. 데이터가 쌓이면 노출 상위 카테고리부터 확장.', '']
    lines.append('다음 수집 대상 추천 (수요 데이터가 쌓이기 전에는 기본 우선순위):')
    ranked = sorted(BACKLOG, key=lambda b: -cat.get(b[2], 0))
    lines += [f'{i+1}. {b[0]} — {b[1]}' for i, b in enumerate(ranked)]
    post('kv', k='recommend', v='\n'.join(lines))
    return len(rows), f'GSC {len(rows)}행, 쿼리 {len(qs)}'

if __name__ == '__main__':
    from facilities import run
    sys.exit(run('weekly-gsc', job_weekly))
