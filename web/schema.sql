CREATE TABLE IF NOT EXISTS facilities (
  id TEXT PRIMARY KEY,            -- 영구 짧은 ID (원천키 해시)
  cat TEXT NOT NULL,              -- library | pool | sports | park
  name TEXT NOT NULL,
  sido TEXT, sido_en TEXT, sigungu TEXT,
  address TEXT, lat REAL, lon REAL, phone TEXT, homepage TEXT, operator TEXT,
  close_rule TEXT,                -- 정기 휴관일 원문
  hours TEXT,                     -- JSON: 평일/토/공휴일 운영시간
  extra TEXT,                     -- JSON: 세부시설 등
  source_name TEXT, source_url TEXT, source_date TEXT,
  hash TEXT, first_seen TEXT, last_seen TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_f_cat_sido ON facilities(cat, sido_en, sigungu);
CREATE INDEX IF NOT EXISTS ix_f_sigungu ON facilities(sido_en, sigungu);
CREATE TABLE IF NOT EXISTS status (  -- 임시 변경(공식 공지 기반). 없으면 '확인 필요' 로 표시
  facility_id TEXT PRIMARY KEY, state TEXT, reason TEXT, start_date TEXT, end_date TEXT,
  detail TEXT, source_url TEXT, checked_at TEXT
);
CREATE TABLE IF NOT EXISTS changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id TEXT, ts TEXT, kind TEXT, summary TEXT, old TEXT, new TEXT, source_url TEXT
);
CREATE INDEX IF NOT EXISTS ix_c_fac ON changes(facility_id, ts);
CREATE INDEX IF NOT EXISTS ix_c_ts ON changes(ts);
CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY, facility_id TEXT, title TEXT, date TEXT, url TEXT, checked_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_n_fac ON notices(facility_id, date);
CREATE TABLE IF NOT EXISTS waste (
  id TEXT PRIMARY KEY, sido TEXT, sido_en TEXT, sigungu TEXT, zone TEXT, zone_area TEXT, data TEXT,
  source_date TEXT, hash TEXT, last_seen TEXT
);
CREATE INDEX IF NOT EXISTS ix_w_sg ON waste(sido_en, sigungu);
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, facility_id TEXT, message TEXT, contact TEXT, ts TEXT, handled INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, facility_id TEXT, consent TEXT, ts TEXT, UNIQUE(email, facility_id));
CREATE TABLE IF NOT EXISTS inquiries (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, org TEXT, email TEXT, message TEXT, ts TEXT);
CREATE TABLE IF NOT EXISTS hits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, day TEXT, path TEXT, status INTEGER,
  klass TEXT,      -- human | search_bot | ai_bot | other_bot
  bot TEXT,        -- 봇 이름
  ref_kind TEXT,   -- ai | search | direct | other
  ref_host TEXT, ref_name TEXT, visitor TEXT, region TEXT
);
CREATE INDEX IF NOT EXISTS ix_h_day ON hits(day, klass);
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, job TEXT, ok INTEGER, count INTEGER, detail TEXT);
CREATE TABLE IF NOT EXISTS gsc (day TEXT, kind TEXT, key TEXT, clicks INTEGER, impressions INTEGER, position REAL, PRIMARY KEY(day, kind, key));
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, ts TEXT);
CREATE TABLE IF NOT EXISTS closures (  -- 임시 휴관 공지: 기관 게시판 공지를 NoticeLens 가 읽어 검증(달력 대조·교차 확인)을 통과한 것만. 한 줄 = 공지 × 시설 × 기간
  id TEXT PRIMARY KEY,            -- 원문 주소 + 시설 + 기간으로 정해지는 값
  facility_id TEXT NOT NULL DEFAULT '',   -- 이 사이트 시설과 이어졌을 때만. 못 이으면 ''
  facility_name TEXT NOT NULL,    -- 공지에 적힌 시설 이름 그대로
  org TEXT,                       -- 공지를 올린 기관
  sido TEXT, sido_en TEXT, sigungu TEXT,
  start_date TEXT NOT NULL,       -- 첫 휴관일 YYYY-MM-DD
  end_date TEXT NOT NULL,         -- 마지막 휴관일. 끝이 안 적힌 공지는 시작일 + 60일(open_ended=1)
  open_ended INTEGER NOT NULL DEFAULT 0,
  start_time TEXT, end_time TEXT, -- 첫날 시작 시각·마지막 날 끝 시각(적혀 있을 때만, HH:MM)
  scope TEXT,                     -- whole | partial
  parts TEXT,                     -- JSON 배열: 일부 휴관일 때 닫는 곳
  reason TEXT,                    -- 사유(공지에 적힌 그대로)
  exceptions TEXT,                -- JSON 배열: 휴관 중에도 쓸 수 있다고 적힌 것
  quote TEXT,                     -- 근거 문구(기간을 공지에 적힌 그대로)
  title TEXT,                     -- 글 제목
  source_url TEXT NOT NULL,       -- 원문 글 주소
  posted TEXT,                    -- 올린 날
  checks TEXT,                    -- JSON: 검증 결과(요일 대조, 교차 확인 방식, 확신도, 날짜가 있던 곳, 참고 표시)
  model TEXT,                     -- 판독 모델(+교차 확인 모델)
  notice_id TEXT NOT NULL,        -- 보내는 쪽의 글 식별자. 같은 글의 행을 묶는다
  hash TEXT,                      -- 내용 해시(바뀐 것만 다시 씀)
  status TEXT NOT NULL DEFAULT 'published',  -- published | withdrawn
  received_at TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_cl_fac ON closures(facility_id, end_date);
CREATE INDEX IF NOT EXISTS ix_cl_end ON closures(end_date);
CREATE INDEX IF NOT EXISTS ix_cl_notice ON closures(notice_id);
