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
