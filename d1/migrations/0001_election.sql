CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  voting_status TEXT NOT NULL DEFAULT 'preparation' CHECK(voting_status IN ('preparation','open','closed','published')),
  voting_ends_at TEXT, results_published_at TEXT
);
INSERT INTO settings(id) VALUES(1);
CREATE TABLE participants (
  id TEXT PRIMARY KEY, discord_id TEXT UNIQUE,
  display_name TEXT NOT NULL CHECK(length(trim(display_name)) BETWEEN 1 AND 80),
  discord_username TEXT, discord_display_name TEXT, discord_avatar TEXT, avatar_object_key TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  can_vote INTEGER NOT NULL DEFAULT 1 CHECK(can_vote IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX participant_avatar ON participants(avatar_object_key);
CREATE INDEX participant_discord_avatar ON participants(discord_avatar);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER, voting_verified INTEGER NOT NULL DEFAULT 0);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_account ON sessions(discord_id);
CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, browser_binding TEXT NOT NULL, redirect_path TEXT NOT NULL, verifier TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX oauth_expiry ON oauth_states(expires_at);
CREATE TABLE oauth_limits (client TEXT NOT NULL, window INTEGER NOT NULL, attempts INTEGER NOT NULL, PRIMARY KEY(client,window));
CREATE INDEX oauth_limit_expiry ON oauth_limits(window);
CREATE TABLE nominations (
  id TEXT PRIMARY KEY, title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
  description TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT 'trophy', sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX nominations_order ON nominations(active,sort_order);
CREATE TABLE nomination_candidates (
  nomination_id TEXT NOT NULL REFERENCES nominations(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  PRIMARY KEY(nomination_id,participant_id)
);
CREATE INDEX candidates_participant ON nomination_candidates(participant_id);
CREATE TABLE clips (
  id TEXT PRIMARY KEY, nomination_id TEXT NOT NULL REFERENCES nominations(id) ON DELETE CASCADE,
  participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL, title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '', source_type TEXT NOT NULL CHECK(source_type IN ('upload','external')),
  object_key TEXT UNIQUE, external_url TEXT, thumbnail_object_key TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK((source_type='upload' AND object_key IS NOT NULL AND external_url IS NULL) OR
        (source_type='external' AND object_key IS NULL AND external_url IS NOT NULL))
);
CREATE INDEX clips_order ON clips(nomination_id,sort_order);
CREATE INDEX clips_thumbnail ON clips(thumbnail_object_key);
CREATE INDEX clips_participant ON clips(participant_id);
CREATE TABLE ballots (
  id TEXT PRIMARY KEY, participant_id TEXT NOT NULL UNIQUE REFERENCES participants(id) ON DELETE RESTRICT,
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE votes (
  id TEXT PRIMARY KEY, ballot_id TEXT NOT NULL REFERENCES ballots(id) ON DELETE CASCADE,
  nomination_id TEXT NOT NULL REFERENCES nominations(id) ON DELETE RESTRICT,
  candidate_id TEXT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  UNIQUE(ballot_id,nomination_id),
  FOREIGN KEY(nomination_id,candidate_id) REFERENCES nomination_candidates(nomination_id,participant_id) ON DELETE RESTRICT
);
CREATE INDEX votes_count ON votes(nomination_id,candidate_id);
CREATE INDEX votes_candidate ON votes(candidate_id);
CREATE TABLE published_results (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL CHECK(json_valid(payload)));
CREATE TABLE published_media (object_key TEXT PRIMARY KEY);
CREATE TABLE storage_cleanup (
  object_key TEXT PRIMARY KEY, not_before INTEGER NOT NULL DEFAULT (unixepoch()), lease TEXT,
  lease_until INTEGER, upload_owner TEXT, nomination_id TEXT
);
CREATE INDEX cleanup_due ON storage_cleanup(not_before);

CREATE TRIGGER ballot_gate BEFORE INSERT ON ballots BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM settings WHERE voting_status='open'
   AND (voting_ends_at IS NULL OR julianday(voting_ends_at)>julianday('now')))
   THEN RAISE(ABORT,'VOTING_NOT_OPEN') END;
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM participants WHERE id=NEW.participant_id AND active=1 AND can_vote=1 AND discord_id IS NOT NULL)
   THEN RAISE(ABORT,'ACCESS_DENIED') END;
END;
CREATE TRIGGER vote_gate BEFORE INSERT ON votes BEGIN
  SELECT CASE WHEN NEW.candidate_id=(SELECT participant_id FROM ballots WHERE id=NEW.ballot_id)
    THEN RAISE(ABORT,'SELF_VOTE_FORBIDDEN') END;
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM nomination_candidates nc
    JOIN participants p ON p.id=nc.participant_id JOIN nominations n ON n.id=nc.nomination_id
    WHERE n.id=NEW.nomination_id AND p.id=NEW.candidate_id AND p.active=1 AND n.active=1)
    THEN RAISE(ABORT,'INVALID_CANDIDATE') END;
END;
CREATE TRIGGER nomination_insert BEFORE INSERT ON nominations WHEN (SELECT voting_status FROM settings)<>'preparation'
BEGIN SELECT RAISE(ABORT,'NOMINATIONS_FROZEN'); END;
CREATE TRIGGER nomination_delete BEFORE DELETE ON nominations WHEN (SELECT voting_status FROM settings)<>'preparation'
BEGIN SELECT RAISE(ABORT,'NOMINATIONS_FROZEN'); END;
CREATE TRIGGER nomination_update BEFORE UPDATE ON nominations
WHEN (SELECT voting_status FROM settings)<>'preparation' AND
 (NEW.title<>OLD.title OR NEW.description<>OLD.description OR NEW.icon<>OLD.icon OR NEW.active<>OLD.active)
BEGIN SELECT RAISE(ABORT,'NOMINATIONS_FROZEN'); END;
CREATE TRIGGER candidate_insert BEFORE INSERT ON nomination_candidates WHEN (SELECT voting_status FROM settings)<>'preparation'
BEGIN SELECT RAISE(ABORT,'CANDIDATES_FROZEN'); END;
CREATE TRIGGER candidate_delete BEFORE DELETE ON nomination_candidates WHEN (SELECT voting_status FROM settings)<>'preparation'
BEGIN SELECT RAISE(ABORT,'CANDIDATES_FROZEN'); END;
CREATE TRIGGER candidate_update BEFORE UPDATE ON nomination_candidates
BEGIN SELECT RAISE(ABORT,'CANDIDATES_FROZEN'); END;
CREATE TRIGGER discord_rebind BEFORE UPDATE OF discord_id ON participants
WHEN NEW.discord_id IS NOT OLD.discord_id AND ((SELECT voting_status FROM settings)='open'
 OR EXISTS(SELECT 1 FROM ballots WHERE participant_id=OLD.id)
 OR EXISTS(SELECT 1 FROM votes WHERE candidate_id=OLD.id))
BEGIN SELECT RAISE(ABORT,'DISCORD_LINK_FROZEN'); END;
CREATE TRIGGER participant_sessions AFTER UPDATE OF active,can_vote,discord_id ON participants
WHEN OLD.discord_id IS NOT NULL AND (NEW.active=0 OR NEW.can_vote=0 OR NEW.discord_id IS NOT OLD.discord_id)
BEGIN DELETE FROM sessions WHERE discord_id=OLD.discord_id; END;

CREATE VIEW election_results AS
WITH counts AS (SELECT nomination_id,candidate_id,count(*) AS votes FROM votes GROUP BY nomination_id,candidate_id),
totals AS (SELECT nomination_id,sum(votes) AS total FROM counts GROUP BY nomination_id),
roster AS (
 SELECT nc.nomination_id,p.id,p.display_name,coalesce(p.avatar_object_key,CASE WHEN p.discord_avatar LIKE 'avatars/%' THEN p.discord_avatar END) avatar_object_key,CASE WHEN p.discord_avatar LIKE 'https://%' THEN p.discord_avatar END discord_avatar,
 coalesce(c.votes,0) AS votes,coalesce(round(100.0*c.votes/nullif(t.total,0),1),0) AS percentage
 FROM nomination_candidates nc JOIN participants p ON p.id=nc.participant_id
 LEFT JOIN counts c ON c.nomination_id=nc.nomination_id AND c.candidate_id=p.id
 LEFT JOIN totals t ON t.nomination_id=nc.nomination_id
)
SELECT n.id,n.title,n.description,n.icon,n.sort_order,coalesce(t.total,0) total_votes,
  (SELECT json_group_array(json_object('id',r.id,'name',r.display_name,'avatar_path',r.avatar_object_key,
     'discordAvatar',r.discord_avatar,'votes',r.votes,'percentage',r.percentage) ORDER BY r.votes DESC,r.display_name,r.id)
   FROM roster r WHERE r.nomination_id=n.id) AS candidates
FROM nominations n LEFT JOIN totals t ON t.nomination_id=n.id
WHERE n.active=1 OR t.total>0;

CREATE TRIGGER state_transitions BEFORE UPDATE OF voting_status ON settings
WHEN NEW.voting_status<>OLD.voting_status AND NEW.voting_status<>'preparation' AND NOT (
 (OLD.voting_status='preparation' AND NEW.voting_status='open') OR
 (OLD.voting_status='open' AND NEW.voting_status='closed') OR
 (OLD.voting_status='closed' AND NEW.voting_status='published')
)
BEGIN SELECT RAISE(ABORT,'INVALID_TRANSITION'); END;
CREATE TRIGGER freeze_results AFTER UPDATE OF voting_status ON settings
WHEN NEW.voting_status='published' AND OLD.voting_status='closed'
BEGIN
 INSERT INTO published_results(id,payload)
 SELECT 1,json_group_array(json_object('id',id,'title',title,'description',description,'icon',icon,
 'totalVotes',total_votes,'candidates',json(candidates)) ORDER BY sort_order,id) FROM election_results;
 INSERT OR IGNORE INTO published_media(object_key)
 SELECT DISTINCT json_extract(c.value,'$.avatar_path') FROM election_results e,json_each(e.candidates) c
 WHERE json_extract(c.value,'$.avatar_path') IS NOT NULL;
END;
CREATE TRIGGER reset_results AFTER UPDATE OF voting_status ON settings
WHEN NEW.voting_status='preparation' AND OLD.voting_status<>'preparation'
BEGIN
 DELETE FROM ballots;
 INSERT OR IGNORE INTO storage_cleanup(object_key) SELECT object_key FROM published_media WHERE object_key LIKE 'snapshots/%';
 DELETE FROM published_media;
 DELETE FROM published_results;
END;

CREATE TRIGGER avatar_attach_insert BEFORE INSERT ON participants WHEN NEW.avatar_object_key IS NOT NULL
BEGIN
 DELETE FROM storage_cleanup WHERE object_key=NEW.avatar_object_key AND lease IS NULL AND not_before>unixepoch();
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'UPLOAD_EXPIRED') END;
END;
CREATE TRIGGER avatar_attach_update BEFORE UPDATE OF avatar_object_key ON participants
WHEN NEW.avatar_object_key IS NOT NULL AND NEW.avatar_object_key IS NOT OLD.avatar_object_key
BEGIN
 DELETE FROM storage_cleanup WHERE object_key=NEW.avatar_object_key AND lease IS NULL AND not_before>unixepoch();
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'UPLOAD_EXPIRED') END;
END;
CREATE TRIGGER discord_avatar_attach BEFORE UPDATE OF discord_avatar ON participants
WHEN NEW.discord_avatar LIKE 'avatars/%' AND NEW.discord_avatar IS NOT OLD.discord_avatar
BEGIN
 DELETE FROM storage_cleanup WHERE object_key=NEW.discord_avatar AND lease IS NULL AND not_before>unixepoch();
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'UPLOAD_EXPIRED') END;
END;
CREATE TRIGGER avatar_retire AFTER UPDATE OF avatar_object_key ON participants
WHEN OLD.avatar_object_key IS NOT NULL AND NEW.avatar_object_key IS NOT OLD.avatar_object_key
BEGIN INSERT OR IGNORE INTO storage_cleanup(object_key) VALUES(OLD.avatar_object_key); END;
CREATE TRIGGER discord_avatar_retire AFTER UPDATE OF discord_avatar ON participants
WHEN OLD.discord_avatar LIKE 'avatars/%' AND NEW.discord_avatar IS NOT OLD.discord_avatar
BEGIN INSERT OR IGNORE INTO storage_cleanup(object_key) VALUES(OLD.discord_avatar); END;
CREATE TRIGGER participant_retire AFTER DELETE ON participants BEGIN
 INSERT OR IGNORE INTO storage_cleanup(object_key) SELECT OLD.avatar_object_key WHERE OLD.avatar_object_key IS NOT NULL;
 INSERT OR IGNORE INTO storage_cleanup(object_key) SELECT OLD.discord_avatar WHERE OLD.discord_avatar LIKE 'avatars/%';
 DELETE FROM sessions WHERE discord_id=OLD.discord_id;
END;
CREATE TRIGGER clip_retire AFTER DELETE ON clips BEGIN
 INSERT OR IGNORE INTO storage_cleanup(object_key) SELECT OLD.object_key WHERE OLD.object_key IS NOT NULL;
 INSERT OR IGNORE INTO storage_cleanup(object_key) SELECT OLD.thumbnail_object_key WHERE OLD.thumbnail_object_key IS NOT NULL;
END;
CREATE TRIGGER clip_claim BEFORE INSERT ON clips WHEN NEW.object_key IS NOT NULL BEGIN
 DELETE FROM storage_cleanup WHERE object_key=NEW.object_key AND nomination_id=NEW.nomination_id
 AND upload_owner IS NOT NULL AND lease IS NULL AND not_before>unixepoch();
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'UPLOAD_EXPIRED') END;
END;

INSERT INTO nominations(id,title,description,icon,sort_order) VALUES
('slay-king','SLAY KING','Главный красавчик и король компании.','crown',10),
('slau-queen','SLAU QUEEN','Главная красотка и королева компании.','sparkles',20),
('zavoz','ЗАВОЗ ГОДА','Самый смешной клип года.','clapperboard',30),
('charisma','ХАРИЗМА ГОДА','Самый харизматичный участник.','flame',40),
('zavozyator','ЗАВОЗЯТОР ГОДА','Человек, который умеет превратить обычный вечер в событие.','beer',50),
('gamer','ГЕЙМЕР ГОДА','Лучший игрок компании.','gamepad-2',60),
('low-skill','ЛОУСКИЛЛ ГОДА','Главный мастер игровых неудач.','skull',70),
('pereobuv','ПЕРЕОБУВ ГОДА','Человек, который чаще всего менял своё мнение или позицию.','repeat-2',80);
