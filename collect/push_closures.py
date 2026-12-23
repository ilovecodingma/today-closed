"""NoticeLens 감시기가 읽은 임시 휴관 공지를 사이트로 올린다.

    python push_closures.py <notices.jsonl 또는 feed.json> [--dry-run] [--sync]

- 입력: 감시기의 out/notices.jsonl(글마다 한 줄) 또는 out/feed.json. 판정이 「게시(publish)」인 글만 보낸다.
- 한 줄 = 공지 × 시설 × 기간. 시설과 이어진 것(links 의 linked)만 facility_id 를 채운다.
- --dry-run: 보낼 내용을 찍기만 하고 아무것도 보내지 않는다(키 없이 된다).
- --sync: 올린 뒤, 사이트에 게시 중인 공지 가운데 이번 입력의 「게시」 목록에 없는 것을 내린다.
- 지어낸 표본(feed.json 의 sample, 모델 이름이 stand-in 인 판독)은 운영 사이트로 보내지 않는다. 로컬 시험 서버에만 --allow-stand-in 으로 보낼 수 있다.
- 받는 쪽은 /api/ingest (op: closures, closures_sync). 키는 다른 수집기와 같이 환경변수 INGEST_KEY, 주소는 SITE_URL.
"""
import argparse, datetime, json, re, sys
from urllib.parse import urlsplit
from common import *

KEEP_DAYS = 30   # 끝난 지 이보다 오래된 기간은 보내지 않는다(받는 쪽도 거른다)


def load(path):
    """(글 목록, 표본 여부). 글은 feed.json 의 item 모양으로 맞춘다."""
    text = open(path, encoding='utf-8').read()
    if path.lower().endswith('.jsonl'):
        return [to_item(json.loads(line)) for line in text.splitlines() if line.strip()], False
    data = json.loads(text)
    if not isinstance(data, dict) or 'items' not in data:
        raise SystemExit('feed.json 모양이 아님(items 없음)')
    return [dict(it, _status='publish') for it in data['items']], bool(data.get('sample'))


def to_item(rec):
    """notices.jsonl 한 줄 → feed.json 의 item 모양(noticelens.monitor.feed_item 과 같은 규칙)."""
    result = rec.get('result') or {}
    verdict = result.get('verdict') or {}
    reading = result.get('reading') or {}
    read_closures = reading.get('closures') or []
    v_closures = verdict.get('closures') or []
    aligned = len(read_closures) == len(v_closures)
    links = rec.get('links') or []
    closures = []
    for i, c in enumerate(v_closures):
        e = dict(facilities=c.get('facilities') or [], scope=c.get('scope'), parts=c.get('parts') or [], periods=c.get('periods') or [])
        if aligned:
            src = read_closures[i]
            e['reason'] = src.get('reason')
            e['quotes'] = [p.get('quote') for p in src.get('periods') or [] if p.get('quote')]
            e['exceptions'] = src.get('exceptions') or []
        if i < len(links):
            e['links'] = links[i]
        closures.append(e)
    return dict(id=rec.get('id'), org=rec.get('org'), sido=rec.get('sido'), sigungu=rec.get('sigungu'), title=rec.get('title'),
                posted=rec.get('posted'), url=rec.get('url'), date_in=rec.get('date_in'), closures=closures,
                confidence=reading.get('confidence'), notes=sorted({r.get('code') for r in verdict.get('reasons') or [] if r.get('code')}),
                models=result.get('models') or {}, _status=verdict.get('status'))


def facility_of(name, entries, single):
    """적힌 이름 하나에 이어진 시설 id. 이름으로 이어진 것만 쓰고, 제목·유일 시설로 이어진 것은 이름이 하나뿐일 때만 쓴다."""
    for e in entries:
        if e.get('status') == 'linked' and e.get('by') == 'name' and e.get('mention') == name and e.get('facility'):
            return e['facility'].get('id') or ''
    if single:
        for e in entries:
            if e.get('status') == 'linked' and e.get('by') in ('title', 'only') and e.get('facility'):
                return e['facility'].get('id') or ''
    return ''


def rows_of(item, today):
    """글 하나 → 보낼 줄들."""
    models = item.get('models') or {}
    cross = [k for k, m in (('transcription', models.get('cross_transcription')), ('reading', models.get('cross_reading'))) if m]
    model = ' + '.join(dict.fromkeys(m for m in (models.get('reader'), models.get('cross_transcription'), models.get('cross_reading')) if m))
    out = []
    cutoff = (today - datetime.timedelta(days=KEEP_DAYS)).isoformat()
    for c in item.get('closures') or []:
        names = [n for n in c.get('facilities') or [] if (n or '').strip()]
        periods = c.get('periods') or []
        quotes = c.get('quotes') or []
        for name in names:
            fid = facility_of(name, c.get('links') or [], len(names) == 1)
            for j, p in enumerate(periods):
                if not p.get('start'):
                    continue
                if not p.get('open_ended') and (p.get('end') or p['start']) < cutoff:
                    continue
                out.append(dict(
                    source_url=item.get('url'), notice_id=item.get('id'), title=item.get('title'), posted=item.get('posted'),
                    org=item.get('org'), sido=item.get('sido'), sigungu=item.get('sigungu'),
                    facility_id=fid, facility_name=name,
                    start_date=p['start'], end_date=p.get('end') or p['start'], open_ended=bool(p.get('open_ended')),
                    start_time=p.get('start_time'), end_time=p.get('end_time'),
                    scope=c.get('scope') or 'whole', parts=c.get('parts') or [], reason=c.get('reason') or '', exceptions=c.get('exceptions') or [],
                    quote=quotes[j] if len(quotes) == len(periods) else ' / '.join(quotes),
                    checks=dict(weekday=bool(p.get('weekday_verified')), cross='+'.join(cross), date_in=item.get('date_in') or '',
                                confidence=item.get('confidence'), notes=item.get('notes') or []),
                    model=model))
    return out


def is_stand_in(item):
    reader = str((item.get('models') or {}).get('reader') or '')
    return not reader or 'stand-in' in reader.lower() or 'fake' in reader.lower()


def is_local(site):
    return (urlsplit(site).hostname or '') in ('127.0.0.1', 'localhost', '::1')


def main(argv=None):
    ap = argparse.ArgumentParser(description='NoticeLens 가 읽은 임시 휴관 공지를 사이트로 올린다')
    ap.add_argument('path', help='감시기의 notices.jsonl 또는 feed.json')
    ap.add_argument('--dry-run', action='store_true', help='보낼 내용을 찍기만 한다')
    ap.add_argument('--sync', action='store_true', help='입력의 「게시」 목록에 없는 게시 중 공지를 내린다')
    ap.add_argument('--allow-empty', action='store_true', help='--sync 에서 「게시」가 0건이어도 진행(게시 중인 것을 전부 내림)')
    ap.add_argument('--allow-stand-in', action='store_true', help='모델이 아닌 대역 판독도 보낸다(로컬 시험 서버에만)')
    ap.add_argument('--today', help='YYYY-MM-DD (기본: 한국 시간 오늘)')
    a = ap.parse_args(argv)
    today = datetime.date.fromisoformat(a.today) if a.today else (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)).date()
    items, sample = load(a.path)
    if (sample or a.allow_stand_in) and not a.dry_run and not is_local(SITE):
        raise SystemExit('지어낸 표본·대역 판독은 운영 사이트로 보내지 않는다(SITE_URL 이 로컬 시험 서버일 때만 --allow-stand-in)')
    if sample and not a.allow_stand_in and not a.dry_run:
        raise SystemExit('이 파일은 지어낸 표본(sample)이다. 보내지 않는다')
    judged = [it for it in items if it.get('_status') == 'publish']
    no_url = [it for it in judged if not it.get('url')]          # 원문 주소가 없으면 실을 수 없다
    held = [it for it in judged if it.get('url') and is_stand_in(it)] if not a.allow_stand_in else []
    pub = [it for it in judged if it.get('url') and it not in held]
    groups = [(it, rows_of(it, today)) for it in pub]
    groups = [(it, rows) for it, rows in groups if rows]
    n_rows = sum(len(rows) for _, rows in groups)
    linked = sum(1 for _, rows in groups for r in rows if r['facility_id'])
    print(f'글 {len(items)}건 중 게시 판정 {len(judged)}건 → 보낼 공지 {len(groups)}건·{n_rows}줄(시설 연결 {linked}줄)'
          + (f', 모델 판독이 아니라 뺀 것 {len(held)}건' if held else '') + (f', 원문 주소가 없어 뺀 것 {len(no_url)}건' if no_url else ''))
    if a.dry_run:
        for it, rows in groups:
            print(f"- {it.get('posted') or '날짜 없음'} {it.get('org') or ''} | {it.get('title') or ''} | {it.get('url')}")
            for r in rows:
                span = r['start_date'] + ('~' if r['open_ended'] else '' if r['end_date'] == r['start_date'] else '~' + r['end_date'])
                print(f"    {r['facility_name']} [{r['facility_id'] or '연결 없음'}] {span} {r['scope']}{' ' + '·'.join(r['parts']) if r['parts'] else ''} | {r['reason']} | “{r['quote']}”")
        print('dry-run: 아무것도 보내지 않음')
        return 0

    def job():
        tot = dict(added=0, updated=0, unchanged=0, withdrawn=0, unlinked=0)
        rejected = []
        batch, size = [], 0

        def flush():
            nonlocal batch, size
            if not batch:
                return
            r = post('closures', batch)
            for k in tot: tot[k] += r.get(k, 0)
            rejected.extend(f"{batch[x['i']]['facility_name']}: {x['why']}" for x in r.get('rejected') or [])
            batch, size = [], 0

        for _, rows in groups:   # 같은 공지의 줄은 한 요청에 모두 담는다(받는 쪽이 빠진 줄을 내리기 때문)
            if size and size + len(rows) > 60:
                flush()
            batch.extend(rows); size += len(rows)
        flush()
        detail = f"공지 {len(groups)}건·{n_rows}줄 | 새로 {tot['added']} 고침 {tot['updated']} 그대로 {tot['unchanged']} 내림 {tot['withdrawn']} 연결 없음 {tot['unlinked']} 거절 {len(rejected)}"
        if a.sync:
            if not groups and not a.allow_empty:
                raise RuntimeError('게시 판정이 0건이라 --sync 를 멈춤(전부 내리려면 --allow-empty)')
            keep = [str(it.get('id') or '') for it, _ in groups]
            odd = [k for k in keep if not re.fullmatch(r'[A-Za-z0-9_.-]{4,64}', k)]
            if odd:   # 받는 쪽은 이 모양이 아닌 식별자를 원문 주소 해시로 바꿔 넣는다 → 목록이 어긋나 멀쩡한 공지가 내려간다
                raise RuntimeError(f'공지 식별자 모양이 받는 쪽과 달라 --sync 를 멈춤(예: {odd[0][:40]})')
            r = post('closures_sync', keep=keep, confirm_empty=bool(a.allow_empty))
            detail += f" | 맞춤: 내림 {r.get('withdrawn', 0)}"
        for line in rejected[:20]: print('거절:', line)
        return n_rows, detail

    from facilities import run
    return run('closures', job)


if __name__ == '__main__':
    sys.exit(main())
