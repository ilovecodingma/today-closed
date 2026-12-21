"""국립공원공단 공원별 탐방안내 페이지(robots.txt 허용 경로 /front/portal/visit/)에서 실시간 통제정보 상태와 공지 목록을 수집."""
import html, re, sys, time, urllib.request
from common import *

BASE = 'https://www.knps.or.kr'
PARKS = {'120700': '8000478', '121900': '7020085', '120200': '7020086', '122800': '8000789', '120600': '7020087', '121200': '7020088', '120800': '7020089',
         '122000': '7020090', '121800': '7020091', '121500': '7020092', '120400': '7020093', '121600': '7020094', '120500': '7020095', '120900': '7020096',
         '121400': '7020097', '121700': '7020098', '121000': '7020099', '120100': '7020100', '121300': '7020101', '122200': '8000275', '121100': '7020102',
         '122400': '8000739', '120300': '7020103'}
KEYWORD = re.compile(r'통제|개방|입산|출입|산불|탐방로|폐쇄|재개')

def fetch(url):
    last = None
    for i in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=40).read().decode('utf-8', 'replace')
        except Exception as e:
            last = e; time.sleep(3 * (i + 1))
    raise RuntimeError(f'{url}: {last}')

def check_robots():
    t = fetch(BASE + '/robots.txt')
    if 'Allow: /front/portal/visit/' not in t: raise RuntimeError('knps robots.txt 변경됨 — 수집 중단 후 확인 필요')

def parse(pid, mn):
    url = f'{BASE}/front/portal/visit/visitCourseMain.do?parkId={pid}&menuNo={mn}'
    t = fetch(url)
    name = re.search(r'<title>\s*([^<\s]+국립공원)', t)
    st = re.search(r'통제정보 보기">\s*([^\s<]+)', t)
    if not name or not st: raise RuntimeError(f'{pid} 페이지 구조 변경')
    notices = []
    sec = t[t.find('<h2>공원별 알림</h2>'):]
    sec = sec[:sec.find('</ul>')]
    for href, title, date in re.findall(r'<li>\s*<a href="([^"]+)"[^>]*>([^<]+)</a><span>([\d.]+)</span>', sec):
        title = html.unescape(title).strip()
        if not KEYWORD.search(title): continue
        nid = re.search(r'pnewsId=(\w+)', href)
        notices.append(dict(id=nid.group(1) if nid else sha(title), facility_id=pid, title=title, date=date.replace('.', '-'), url=BASE + html.unescape(href)))
    return url, name.group(1), st.group(1), notices

def job_parks():
    check_robots()
    fac, stat, notes = [], [], []
    for pid, mn in PARKS.items():
        url, name, state, ns = parse(pid, mn)
        reason = ns[0]['title'] if ns else ''
        fac.append(dict(id=pid, cat='park', name=name, sido='', sigungu='', address='', lat=None, lon=None, phone='', homepage=url, operator='국립공원공단',
                        close_rule='', hours='', extra='', source_name='국립공원공단 탐방안내', source_url=url, source_date=time.strftime('%Y-%m-%d'),
                        hash=sha(name + url, 16)))
        stat.append(dict(facility_id=pid, state=state, reason=reason if state != '정상' else '', source_url=url, start_date=ns[0]['date'] if ns and state != '정상' else ''))
        notes += ns
        time.sleep(1.5)
    post_all('facilities', fac)
    post('status', stat)
    for i in range(0, len(notes), 40): post('notices', notes[i:i + 40])
    part = sum(1 for s in stat if s['state'] != '정상')
    return len(fac), f'국립공원 {len(fac)}곳, 일부통제 {part}곳, 공지 {len(notes)}건'

if __name__ == '__main__':
    from facilities import run
    sys.exit(run('parks', job_parks))
