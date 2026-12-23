# 오늘휴관 (today-closed)

공공시설 휴관·운영, 쓰레기 배출, 국립공원 탐방로 통제 정보를 공식 자료에서 자동 수집해 보여 주는 서비스.

- web/ : Astro(SSR) + Cloudflare Workers + D1
- collect/ : Python 수집기 (GitHub Actions 6시간/일/주 주기) → Worker `/api/ingest`(Bearer)
- collect/push_closures.py : 임시 휴관 공지(공지 판독기 NoticeLens 의 notices.jsonl 중 「게시」 판정)를 `/api/ingest` 의 `closures` op 로 올림. `--dry-run` 은 찍기만, `--sync` 는 목록에 없는 공지를 내림. 받은 공지는 D1 `closures` 표 → 시설 쪽 상자·목록 배지·`/imsi`
- 비밀값은 저장소에 두지 않음 (Actions Secrets, wrangler secret)
