"""도서관·공공시설 개방정보(수영장·체육시설)·쓰레기 배출 표준데이터 수집 → Worker ingest."""
import json, sys
from common import *
import stddata

SIDO_PREFIX = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충청북', '충청남', '전북', '전라북', '전남', '전라남', '경상북', '경상남', '제주']
def is_sido(t): return any(t.startswith(p) for p in SIDO_PREFIX)

def clean(v): return (v or '').strip()
def hrs(a, b): 
    a, b = clean(a), clean(b)
    return f'{a} ~ {b}' if a and b and a != b else ''

def lib_rows(rows):
    out = {}
    for r in rows:
        name = clean(r.get('LBRRY_NM')); sido = clean(r.get('CTPRVN_NM'))
        if not name or not sido: continue
        addr = clean(r.get('RDNMADR'))
        hours = [[k, v] for k, v in [('평일 운영시간', hrs(r.get('WEEKDAY_OPER_OPEN_HHMM'), r.get('WEEKDAY_OPER_COLSE_HHMM'))),
                 ('토요일 운영시간', hrs(r.get('SAT_OPER_OPER_OPEN_HHMM'), r.get('SAT_OPER_CLOSE_HHMM'))),
                 ('공휴일 운영시간', hrs(r.get('HOLIDAY_OPER_OPEN_HHMM'), r.get('HOLIDAY_CLOSE_OPEN_HHMM')))] if v]
        extra = [[k, v] for k, v in [('도서관 유형', clean(r.get('LBRRY_SE'))), ('열람 좌석 수', clean(r.get('SEAT_CO'))), ('장서 수', clean(r.get('BOOK_CO'))),
                 ('대출 가능', (clean(r.get('LON_CO')) + '권 / ' + clean(r.get('LON_DAYCNT')) + '일') if clean(r.get('LON_CO')) else '')] if v]
        fid = sha('lib|' + clean(r.get('INSTT_CODE')) + '|' + name + '|' + addr)
        row = dict(id=fid, cat='library', name=name, sido=sido, sigungu=clean(r.get('SIGNGU_NM')), address=addr,
                   lat=float(r['LATITUDE']) if clean(r.get('LATITUDE')) not in ('', None) else None,
                   lon=float(r['LONGITUDE']) if clean(r.get('LONGITUDE')) not in ('', None) else None,
                   phone=clean(r.get('PHONE_NUMBER')), homepage=clean(r.get('HOMEPAGE_URL')), operator=clean(r.get('OPER_INSTITUTION_NM')),
                   close_rule=clean(r.get('CLOSE_DAY')), hours=json.dumps(hours, ensure_ascii=False) if hours else '', extra=json.dumps(extra, ensure_ascii=False) if extra else '',
                   source_name='공공데이터포털 전국도서관표준데이터', source_url='https://www.data.go.kr/data/15013109/standard.do', source_date=clean(r.get('REFERENCE_DATE')))
        out[fid] = row
    return list(out.values())

SPORT_TYPES = ('체육관', '축구장', '테니스장', '풋살', '족구장', '야구장', '배드', '농구장', '다목적경기장', '다목적구장', '배구장', '골프', '게이트볼', '탁구', '볼링', '헬스', '씨름', '체조', '파크골프', '운동장')
def open_rows(rows):
    out = {}
    for r in rows:
        name = clean(r.get('OPEN_FCLTY_NM')); typ = clean(r.get('OPEN_FCLTY_TYPE')); loc = clean(r.get('OPEN_LC_NM'))
        addr = clean(r.get('RDNMADR')) or clean(r.get('LNMADR'))
        if '수영장' in name or '수영장' in typ: cat = 'pool'
        elif any(t in typ for t in SPORT_TYPES) or any(t in name for t in ('체육관', '체육센터', '경기장', '운동장', '구장')): cat = 'sports'
        else: continue
        toks = addr.split()
        sido = toks[0] if toks and is_sido(toks[0]) else (clean(r.get('INSTT_NM')).split() or [''])[0]
        if not is_sido(sido): continue
        sg = toks[1] if len(toks) > 1 else ''
        hours = [[k, v] for k, v in [('평일 운영시간', hrs(r.get('WEEKDAY_OPER_OPEN_HHMM'), r.get('WEEKDAY_OPER_COLSE_HHMM'))), ('주말 운영시간', hrs(r.get('WKEND_OPER_OPEN_HHMM'), r.get('WKEND_OPER_CLOSE_HHMM')))] if v]
        fee = ''
        if clean(r.get('RNTFEE')) and clean(r.get('USE_STDR_TIME')):
            fee = f"{clean(r.get('USE_STDR_TIME'))}시간 {clean(r.get('RNTFEE'))}원 (유료 여부 {clean(r.get('PCHRG_USE_YN')) or '정보 없음'})"
        extra = [[k, v] for k, v in [('시설 종류', typ), ('소재 시설', loc), ('수용 인원', clean(r.get('ACEPTNC_POSBL_CO'))), ('면적(㎡)', clean(r.get('AR'))), ('이용료', fee),
                 ('부대시설·장비', clean(r.get('ETC_FCLTY'))), ('접수 방법', clean(r.get('SBSCRPTN_MTH_SE')))] if v and v != '0']
        fid = sha('open|' + clean(r.get('INSTT_CODE')) + '|' + name + '|' + loc + '|' + addr)
        out[fid] = dict(id=fid, cat=cat, name=(name if loc in name or not loc else f'{loc} {name}'), sido=sido, sigungu=sg, address=addr,
                   lat=float(r['LATITUDE']) if clean(r.get('LATITUDE')) else None, lon=float(r['LONGITUDE']) if clean(r.get('LONGITUDE')) else None,
                   phone=clean(r.get('PHONE_NUMBER')), homepage=clean(r.get('HOMEPAGE_URL')) or clean(r.get('FCLTY_PIC_INFO')), operator=clean(r.get('INSTITUTION_NM')) or clean(r.get('INSTT_NM')),
                   close_rule=clean(r.get('RSTDE')), hours=json.dumps(hours, ensure_ascii=False) if hours else '', extra=json.dumps(extra, ensure_ascii=False) if extra else '',
                   source_name='공공데이터포털 전국공공시설개방정보표준데이터', source_url='https://www.data.go.kr/data/15013117/standard.do', source_date=clean(r.get('REFERENCE_DATE')))
    return list(out.values())

def waste_rows(rows):
    out = {}
    for r in rows:
        sido = clean(r.get('CTPRVN_NM')); sg = clean(r.get('SIGNGU_NM'))
        if not sg:
            t = clean(r.get('INSTT_NM')).split(); sg = t[-1] if len(t) > 1 else ''
        if not sido or not sg: continue
        zone, area = clean(r.get('MANAGE_ZONE_NM')), clean(r.get('MANAGE_ZONE_AREA_NM'))
        base = sha('waste|' + clean(r.get('INSTT_CODE')) + '|' + zone + '|' + area + '|' + clean(r.get('EXHST_PLACE_TYPE')), 10)
        fid, k = base, 1
        while fid in out: k += 1; fid = base + str(k)
        sec = lambda d, s, e, m: dict(days=clean(r.get(d)), start=clean(r.get(s)), end=clean(r.get(e)), method=clean(r.get(m)))
        data = dict(life=sec('LVLH_EXHST_AY', 'LVLH_TRASH_BEGIN_TIME', 'LVLH_TRASH_END_TIME', 'LVLH_TRASH_EXHST_MTH'),
                    food=sec('FD_EXHST_DAY', 'FD_TRASH_BEGIN_TIME', 'FD_TRASH_END_TIME', 'FD_TRASH_EXHST_MTH'),
                    reuse=sec('RUSE_EXHST_AY', 'RUSE_BEGIN_TIME', 'RUSE_END_TIME', 'RUSE_EXHST_MTH'),
                    bulky=dict(days='', start=clean(r.get('WSTE_BEGIN_TIME')), end=clean(r.get('WSTE_END_TIME')), method=clean(r.get('WSTE_EXHST_MTH')), place=clean(r.get('WSTE_EXHST_PLACE'))),
                    place_type=clean(r.get('EXHST_PLACE_TYPE')), place=clean(r.get('EXHST_PLACE')), none_day=clean(r.get('NONE_TKAWY_DAY')),
                    dept=clean(r.get('CHRG_DEPT_NM')), phone=clean(r.get('PHONE_NUMBER')))
        out[fid] = dict(id=fid, sido=sido, sigungu=sg, zone=zone, zone_area=area, data=json.dumps(data, ensure_ascii=False, sort_keys=True), source_date=clean(r.get('REFERENCE_DATE')))
    return list(out.values())

def with_hash(rows, keys):
    for r in rows: r['hash'] = sha(json.dumps([r.get(k) for k in keys], ensure_ascii=False), 16)
    return rows

def run(job, fn):
    try:
        n, detail = fn()
        post('run', job=job, ok=True, count=n, detail=detail)
        print(job, 'OK', n, detail)
        return 0
    except Exception as e:
        print(job, 'FAIL', e)
        # SOFT_FAIL: 보조 수집(해외 러너)의 접속 실패는 실행 기록에 실패로 남기지 않는다. 주 수집은 국내 PC, 장기 미갱신은 daily.py 가 잡는다.
        if not os.environ.get('SOFT_FAIL'):
            try: post('run', job=job, ok=False, count=0, detail=str(e))
            except Exception: pass
        return 1

def job_facilities():
    _, _, lib = stddata.fetch('15013109')
    _, _, op = stddata.fetch('15013117')
    L = with_hash(lib_rows(lib), ['name', 'sigungu', 'address', 'phone', 'homepage', 'close_rule', 'hours', 'extra'])
    O = with_hash(open_rows(op), ['name', 'sigungu', 'address', 'phone', 'homepage', 'close_rule', 'hours', 'extra'])
    if len(L) < 1000 or len(O) < 200: raise RuntimeError(f'수집 건수 이상: 도서관 {len(L)}, 개방시설 {len(O)}')
    a = post_all('facilities', L); b = post_all('facilities', O)
    pools = sum(1 for r in O if r['cat'] == 'pool'); sports = sum(1 for r in O if r['cat'] == 'sports')
    return len(L) + len(O), f'도서관 {len(L)} 수영장 {pools} 체육시설 {sports} | 신규 {a["added"]+b["added"]} 변경 {a["changed"]+b["changed"]}'

def job_waste():
    _, _, w = stddata.fetch('15025450')
    W = with_hash(waste_rows(w), ['sido', 'sigungu', 'zone', 'zone_area', 'data'])
    if len(W) < 500: raise RuntimeError(f'배출정보 건수 이상: {len(W)}')
    a = post_all('waste', W)
    return len(W), f'배출정보 {len(W)}건 {len(set((r["sido"], r["sigungu"]) for r in W))}개 시군구 | 신규 {a["added"]} 변경 {a["changed"]}'

if __name__ == '__main__':
    rc = 0
    for j in sys.argv[1:] or ['facilities', 'waste']:
        rc |= run(j, {'facilities': job_facilities, 'waste': job_waste}[j])
    sys.exit(rc)
