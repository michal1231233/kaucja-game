-- KAUCJA GAME 3.0.0 — wspólna mapa, atomowa zbiórka, czat mapy
-- Uruchom CAŁY skrypt w SQL Editor tego samego projektu Supabase.
-- Wymaga dotychczasowych tabel z 2.4–2.6. Nie usuwa kont, zapisów ani znajomych.
BEGIN;

CREATE TABLE IF NOT EXISTS public.kaucja_v30_bottles (
 map text NOT NULL CHECK (map IN ('estate','park','industrial','center','harbor','resort','capital')),
 slot integer NOT NULL CHECK(slot BETWEEN 1 AND 55),
 generation bigint NOT NULL DEFAULT 1 CHECK(generation>0),
 x integer NOT NULL CHECK(x BETWEEN 560 AND 4060),
 t integer NOT NULL CHECK(t BETWEEN 0 AND 7),
 respawn_at timestamptz,
 PRIMARY KEY(map,slot)
);
CREATE TABLE IF NOT EXISTS public.kaucja_v30_chat_sessions (
 sid text PRIMARY KEY CHECK(sid ~ '^[A-Za-z0-9_-]{12,90}$'),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 map text NOT NULL CHECK(map IN ('estate','park','industrial','center','harbor','resort','capital')),
 seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.kaucja_v30_messages (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 sid text NOT NULL,
 map text NOT NULL CHECK(map IN ('estate','park','industrial','center','harbor','resort','capital')),
 body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 100),
 sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kaucja_v30_messages_map_time ON public.kaucja_v30_messages(map,sent_at);
CREATE INDEX IF NOT EXISTS kaucja_v30_sessions_time ON public.kaucja_v30_chat_sessions(seen_at);
ALTER TABLE public.kaucja_v30_bottles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kaucja_v30_chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kaucja_v30_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kaucja_v30_bottles,public.kaucja_v30_chat_sessions,public.kaucja_v30_messages FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.kaucja_v30_min_level(p_map text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE p_map WHEN 'estate' THEN 1 WHEN 'park' THEN 5 WHEN 'industrial' THEN 10
 WHEN 'center' THEN 15 WHEN 'harbor' THEN 25 WHEN 'resort' THEN 40 WHEN 'capital' THEN 60 ELSE NULL END;
$$;

-- One shared distribution per zone, independent of the client clock, luck, or session.
CREATE OR REPLACE FUNCTION public.kaucja_v30_random_type(p_map text)
RETURNS integer LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE weights numeric[]; r numeric; total numeric:=0; i integer;
BEGIN
 weights:=CASE p_map
 WHEN 'estate' THEN ARRAY[70,30,0,0,0,0,0,.12]::numeric[]
 WHEN 'park' THEN ARRAY[50,30,20,0,0,0,0,.16]::numeric[]
 WHEN 'industrial' THEN ARRAY[40,28,22,10,0,0,0,.20]::numeric[]
 WHEN 'center' THEN ARRAY[34,28,23,12,3,.18,.025,.25]::numeric[]
 WHEN 'harbor' THEN ARRAY[24,25,24,18,8,.50,.08,.45]::numeric[]
 WHEN 'resort' THEN ARRAY[20,20,24,22,12,1,.15,.65]::numeric[]
 WHEN 'capital' THEN ARRAY[14,16,24,26,17,1.8,.35,.9]::numeric[]
 ELSE NULL END;
 IF weights IS NULL THEN RAISE EXCEPTION 'Invalid map'; END IF;
 FOR i IN 1..8 LOOP total:=total+weights[i]; END LOOP;
 r:=pg_catalog.random()*total;
 FOR i IN 1..8 LOOP
  IF weights[i]>0 AND r<weights[i] THEN RETURN i-1; END IF;
  r:=r-weights[i];
 END LOOP;
 RETURN 0;
END $$;

INSERT INTO public.kaucja_v30_bottles(map,slot,x,t)
 SELECT m.map,n.slot,560+floor(random()*3501)::integer,public.kaucja_v30_random_type(m.map)
 FROM unnest(ARRAY['estate','park','industrial','center','harbor','resort','capital']) AS m(map)
 CROSS JOIN generate_series(1,55) AS n(slot)
 ON CONFLICT(map,slot) DO NOTHING;

-- Pull current authoritative bottle locations and transient chat bubbles.
-- Generation changes when a bottle respawns, so stale clicks cannot claim a new spawn.
CREATE OR REPLACE FUNCTION public.kaucja_v30_world(p_map text,p_sid text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); lv integer; minimum integer:=public.kaucja_v30_min_level(p_map);
 now_at timestamptz:=clock_timestamp(); pool jsonb; msgs jsonb;
BEGIN
 IF u IS NULL OR minimum IS NULL OR p_sid IS NULL OR p_sid !~ '^[A-Za-z0-9_-]{12,90}$' THEN RAISE EXCEPTION 'Invalid world request'; END IF;
 SELECT (s.snapshot->>'level')::integer INTO lv FROM public.kaucja_player_saves s WHERE s.user_id=u;
 IF lv IS NULL OR lv<minimum THEN RAISE EXCEPTION 'Map locked'; END IF;
 INSERT INTO public.kaucja_v30_chat_sessions AS sess(sid,user_id,map,seen_at) VALUES(p_sid,u,p_map,now_at)
 ON CONFLICT(sid) DO UPDATE SET map=EXCLUDED.map,seen_at=EXCLUDED.seen_at WHERE sess.user_id=u;
 IF NOT FOUND THEN RAISE EXCEPTION 'Session mismatch'; END IF;
 -- One atomic refresh for due bottles. Concurrent callers see the same generations.
 UPDATE public.kaucja_v30_bottles b SET
  x=560+floor(random()*3501)::integer,t=public.kaucja_v30_random_type(b.map),
  generation=b.generation+1,respawn_at=NULL
 WHERE b.map=p_map AND b.respawn_at<=now_at;
 SELECT coalesce(jsonb_agg(jsonb_build_object('slot',b.slot,'generation',b.generation,'x',b.x,'t',b.t,'taken',b.respawn_at IS NOT NULL) ORDER BY b.slot),'[]'::jsonb)
 INTO pool FROM public.kaucja_v30_bottles b WHERE b.map=p_map;
 SELECT coalesce(jsonb_agg(jsonb_build_object('sid',m.sid,'body',m.body,'remaining_ms',greatest(0,least(8000,floor(extract(epoch FROM (m.sent_at+interval '8 seconds'-clock_timestamp()))*1000)::integer)))),'[]'::jsonb)
 INTO msgs FROM public.kaucja_v30_messages m JOIN public.kaucja_v30_chat_sessions ss ON ss.sid=m.sid AND ss.user_id=m.user_id AND ss.map=m.map
 WHERE m.map=p_map AND m.sent_at>now_at-interval '8 seconds' AND ss.seen_at>now_at-interval '20 seconds';
 RETURN jsonb_build_object('bottles',pool,'messages',msgs);
END $$;

-- Atomic first-come first-served claim plus optimistic player-save revision.
-- The old game remains a client-side economy; validate core reward deltas here.
-- Both rows commit together, or neither does.
CREATE OR REPLACE FUNCTION public.kaucja_v30_claim(p_map text,p_slot integer,p_generation bigint,p_revision integer,p_next jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid:=auth.uid(); old_s jsonb; rev integer; minimum integer:=public.kaucja_v30_min_level(p_map);
 b public.kaucja_v30_bottles%ROWTYPE; lv integer; current_x numeric; can_range numeric;
 coin_values integer[]:=ARRAY[1,2,3,5,12,100,500,20]; xp_values integer[]:=ARRAY[5,7,10,15,35,90,220,45];
 value integer; earn_xp integer; next_xp bigint; next_lv integer; next_mission integer; bonus integer:=0;
BEGIN
 IF u IS NULL OR minimum IS NULL OR p_slot IS NULL OR p_slot NOT BETWEEN 1 AND 55 OR p_generation IS NULL OR p_generation<1 THEN RAISE EXCEPTION 'Invalid claim'; END IF;
 SELECT s.snapshot,s.revision INTO old_s,rev FROM public.kaucja_player_saves s WHERE s.user_id=u FOR UPDATE;
 IF NOT FOUND OR rev IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('status','conflict'); END IF;
 lv:=(old_s->>'level')::integer;
 IF lv<minimum THEN RETURN jsonb_build_object('status','locked'); END IF;
 IF old_s->>'activeMap' IS DISTINCT FROM p_map THEN RETURN jsonb_build_object('status','map'); END IF;
 IF (old_s->>'bag')::numeric >= (old_s->>'cap')::numeric THEN RETURN jsonb_build_object('status','full'); END IF;
 SELECT * INTO b FROM public.kaucja_v30_bottles w WHERE w.map=p_map AND w.slot=p_slot FOR UPDATE;
 IF NOT FOUND OR b.generation<>p_generation OR b.respawn_at IS NOT NULL THEN RETURN jsonb_build_object('status','taken'); END IF;
 IF b.t=6 AND lv<20 THEN RETURN jsonb_build_object('status','locked'); END IF;
 current_x:= (old_s->'mapPositions'->>p_map)::numeric;
 can_range:=least(10000,greatest(55,coalesce((old_s->>'range')::numeric,55)));
 IF old_s#>>'{pets,active}'='dog' THEN
  can_range:=can_range+8+2*least(10,greatest(1,coalesce((old_s#>>'{expansion,petProgress,dog,level}')::integer,1)));
  -- Aport can reach 20 farther for common types only, and only from pet level 3.
  IF b.t<=1 AND coalesce((old_s#>>'{expansion,petProgress,dog,level}')::integer,1)>=3 THEN can_range:=can_range+20; END IF;
 END IF;
 IF current_x IS NULL OR current_x<300 OR current_x>4100 OR abs(b.x-current_x)>=can_range THEN RETURN jsonb_build_object('status','range'); END IF;
 value:=coin_values[b.t+1]; earn_xp:=xp_values[b.t+1];
 next_mission:=(old_s->>'mission')::integer+1; IF next_mission=10 THEN next_mission:=0;bonus:=100;earn_xp:=earn_xp+100; END IF;
 next_lv:=lv;next_xp:=(old_s->>'xp')::bigint+earn_xp;
 WHILE next_lv<100 AND next_xp>=350+150*next_lv+12*next_lv*next_lv LOOP
  next_xp:=next_xp-(350+150*next_lv+12*next_lv*next_lv);next_lv:=next_lv+1;
 END LOOP;
 IF next_lv>=100 THEN next_xp:=0; END IF;
 -- Guard exact economic deltas and keep equipment/appearance, map and cap unchanged.
 IF p_next IS NULL OR jsonb_typeof(p_next) IS DISTINCT FROM 'object' OR p_next->>'version' IS DISTINCT FROM '24'
 OR p_next->>'activeMap' IS DISTINCT FROM p_map
 OR p_next->'cap' IS DISTINCT FROM old_s->'cap'
 OR p_next->'look' IS DISTINCT FROM old_s->'look'
 OR p_next->'pets' IS DISTINCT FROM old_s->'pets'
 OR p_next->'gloves' IS DISTINCT FROM old_s->'gloves'
 OR p_next->'range' IS DISTINCT FROM old_s->'range'
 OR p_next->'speed' IS DISTINCT FROM old_s->'speed'
 OR p_next->'luck' IS DISTINCT FROM old_s->'luck'
 OR p_next->'mapPositions' IS DISTINCT FROM old_s->'mapPositions'
 OR (p_next->>'bag')::numeric IS DISTINCT FROM (old_s->>'bag')::numeric+1
 OR (p_next->>'haul')::numeric IS DISTINCT FROM (old_s->>'haul')::numeric+value
 OR (p_next->>'coins')::numeric IS DISTINCT FROM (old_s->>'coins')::numeric+bonus
 OR (p_next->>'xp')::numeric IS DISTINCT FROM next_xp::numeric
 OR (p_next->>'level')::numeric IS DISTINCT FROM next_lv::numeric
 OR (p_next->>'mission')::numeric IS DISTINCT FROM next_mission::numeric
 OR (p_next#>>'{profile,collected}')::numeric IS DISTINCT FROM (old_s#>>'{profile,collected}')::numeric+1
 OR (p_next#>>'{profile,earned}')::numeric IS DISTINCT FROM (old_s#>>'{profile,earned}')::numeric+bonus
 OR (p_next#>>'{profile,totalXP}')::numeric IS DISTINCT FROM (old_s#>>'{profile,totalXP}')::numeric+earn_xp
 OR (p_next#>>'{profile,missions}')::numeric IS DISTINCT FROM (old_s#>>'{profile,missions}')::numeric+(bonus/100)
 OR (p_next->'profile'->'types'->>b.t)::numeric IS DISTINCT FROM (old_s->'profile'->'types'->>b.t)::numeric+1
 THEN RAISE EXCEPTION 'Invalid bottle reward'; END IF;
 UPDATE public.kaucja_v30_bottles SET respawn_at=clock_timestamp()+interval '45 seconds' WHERE map=p_map AND slot=p_slot;
 UPDATE public.kaucja_player_saves SET snapshot=p_next,revision=rev+1 WHERE user_id=u;
 RETURN jsonb_build_object('status','ok','revision',rev+1);
END $$;

-- Ephemeral map chat, server rate-limited per account (not per device).
CREATE OR REPLACE FUNCTION public.kaucja_v30_chat(p_map text,p_sid text,p_body text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); at_time timestamptz:=clock_timestamp(); msg text:=btrim(p_body); minimum integer:=public.kaucja_v30_min_level(p_map);
BEGIN
 IF u IS NULL OR minimum IS NULL OR msg IS NULL OR char_length(msg) NOT BETWEEN 1 AND 100 OR msg ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid message'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.kaucja_v30_chat_sessions ss WHERE ss.sid=p_sid AND ss.user_id=u AND ss.map=p_map AND ss.seen_at>at_time-interval '20 seconds') THEN RAISE EXCEPTION 'Map session required'; END IF;
 -- Atomically reject attempts closer than three seconds.
 INSERT INTO public.kaucja_v30_messages AS m(user_id,sid,map,body,sent_at)
 VALUES(u,p_sid,p_map,msg,at_time)
 ON CONFLICT(user_id) DO UPDATE SET sid=EXCLUDED.sid,map=EXCLUDED.map,body=EXCLUDED.body,sent_at=EXCLUDED.sent_at
 WHERE m.sent_at<=at_time-interval '3 seconds';
 IF NOT FOUND THEN RAISE EXCEPTION 'Wait before sending another message'; END IF;
 -- No conversation history; discard old ephemeral rows when chat is used.
 DELETE FROM public.kaucja_v30_messages WHERE sent_at<at_time-interval '1 minute';
 DELETE FROM public.kaucja_v30_chat_sessions WHERE seen_at<at_time-interval '10 minutes';
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.kaucja_v30_min_level(text),public.kaucja_v30_random_type(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.kaucja_v30_world(text,text),public.kaucja_v30_claim(text,integer,bigint,integer,jsonb),public.kaucja_v30_chat(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.kaucja_v30_world(text,text),public.kaucja_v30_claim(text,integer,bigint,integer,jsonb),public.kaucja_v30_chat(text,text,text) TO authenticated;

-- New private versioned channels. Leave prior 2.5 policies intact for backward compatibility.
DROP POLICY IF EXISTS kaucja_v30_read_map ON realtime.messages;
CREATE POLICY kaucja_v30_read_map ON realtime.messages FOR SELECT TO authenticated USING (
 (SELECT auth.uid()) IS NOT NULL AND extension IN ('broadcast','presence') AND (SELECT realtime.topic()) IN
 ('kaucja:v30:estate','kaucja:v30:park','kaucja:v30:industrial','kaucja:v30:center','kaucja:v30:harbor','kaucja:v30:resort','kaucja:v30:capital')
);
DROP POLICY IF EXISTS kaucja_v30_send_map ON realtime.messages;
CREATE POLICY kaucja_v30_send_map ON realtime.messages FOR INSERT TO authenticated WITH CHECK (
 (SELECT auth.uid()) IS NOT NULL AND extension IN ('broadcast','presence') AND (SELECT realtime.topic()) IN
 ('kaucja:v30:estate','kaucja:v30:park','kaucja:v30:industrial','kaucja:v30:center','kaucja:v30:harbor','kaucja:v30:resort','kaucja:v30:capital')
);
COMMIT;
