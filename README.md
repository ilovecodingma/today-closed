# 오늘휴관 (today-closed)

공공시설 휴관·운영, 쓰레기 배출, 국립공원 탐방로 통제 정보를 공식 자료에서 자동 수집해 보여 주는 서비스.

- web/ : Astro(SSR) + Cloudflare Workers + D1
- collect/ : Python 수집기 (GitHub Actions 6시간/일/주 주기) → Worker `/api/ingest`(Bearer)
- 비밀값은 저장소에 두지 않음 (Actions Secrets, wrangler secret)
