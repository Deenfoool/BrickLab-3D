#!/usr/bin/env python3
"""Fixed, read-only host collector. Publishes aggregate diagnostics, never raw logs/secrets."""
import json
import gzip
from collections import Counter, defaultdict
from urllib.parse import urlsplit, parse_qs
import grp
import os
import pathlib
import re
import shutil
import sqlite3
from contextlib import closing
import datetime
import subprocess
import time
import urllib.request

ROOT = "/opt/bricklab-cloud"
DEST = pathlib.Path("/run/bricklab-control/snapshot.json")

def run(args, sql=None):
    try:
        p = subprocess.run(args, input=sql, text=True, capture_output=True, cwd=ROOT, timeout=12)
        return p.stdout.strip() if p.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None

def cpu():
    def sample():
        v = list(map(int, pathlib.Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
        return sum(v), v[3] + v[4]
    a, b = sample()
    time.sleep(1)
    c, d = sample()
    return str(round(100 * (1 - (d-b)/(c-a)))) + "%" if c > a else "нет данных"

def health(url):
    try:
        with urllib.request.urlopen(url, timeout=5) as r:
            return "OK" if r.status == 200 else "HTTP " + str(r.status)
    except (OSError, ValueError):
        return "ошибка"

def unit(name):
    raw = run(["systemctl", "show", name, "-p", "LoadState", "-p", "ActiveState",
               "-p", "Result", "-p", "ExecMainExitTimestamp"])
    if not raw:
        return "нет данных"
    values = dict(line.split("=", 1) for line in raw.splitlines() if "=" in line)
    if values.get("LoadState") != "loaded":
        return "не установлен"
    return " / ".join(values.get(k) or "—" for k in ("ActiveState", "Result", "ExecMainExitTimestamp"))

def query(sql):
    result = run(["docker", "compose", "exec", "-T", "db", "sh", "-c",
        'PGPASSWORD="$POSTGRES_PASSWORD" PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=5000" exec psql -X -qAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -U bricklab_admin -d bricklab'], sql)
    try:
        return json.loads(result)
    except (TypeError, ValueError):
        return {}

def audit():
    path = pathlib.Path("/var/lib/bricklab-control-actions/audit.sqlite3")
    if not path.exists():
        return {"recent": []}
    try:
        with closing(sqlite3.connect("file:"+str(path)+"?mode=ro", uri=True, timeout=2)) as db:
            source = "source" if "source" in {r[1] for r in db.execute("PRAGMA table_info(audit)")} else "'telegram'"
            rows = db.execute("SELECT action,started,result,"+source+" FROM audit ORDER BY started DESC,rowid DESC LIMIT 8").fetchall()
        return {"recent": [{"action": a, "date": datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%d.%m %H:%M UTC"), "result": r, "source": "recovery" if origin=="recovery" else "telegram"}
                           for a,t,r,origin in rows if a in ("restart","backup","deploy","maintenance_on","maintenance_off") and r in ("started","ok","failed","unknown","not_running","health_failed","queued","approval_required")]}
    except (sqlite3.Error, ValueError, OSError, OverflowError):
        return {}

# Only fixed route buckets and source names leave this collector.
# No IP, UA, referrer URL, campaign text, raw request or unique-visitor estimate.
TRAFFIC_LINE = re.compile(r'^\S+ \S+ \S+ \[([^\]]+)\] "(\S+) (\S+) [^"]+" (\d{3}) \S+ "([^"]*)" "([^"]*)"')
TRAFFIC_BOT = re.compile(r'bot|crawler|spider|curl|wget|python|headless|facebookexternalhit|preview|uptime|scanner|monitor|slurp|lighthouse',re.I)
TRAFFIC_MSK = datetime.timezone(datetime.timedelta(hours=3))

def traffic_route(path):
    if path == "/": return "home"
    if path in ("/championships/season-01","/championships/season-01/en"): return "season"
    if path in ("/championships/season-01/rules","/championships/season-01/rules/en"): return "rules"
    if path in ("/showcase","/showcase/en") or re.fullmatch(r"/showcase/build/[0-9a-f-]{36}(/en)?",path,re.I): return "showcase"
    if path in ("/editor","/instructions","/sets","/parts","/mechanics","/updates","/learn","/en") or re.fullmatch(r"/(?:sets|parts|learn)/[a-zA-Z0-9_-]{1,60}",path): return "info"
    if path in ("/builds","/community") or re.fullmatch(r"/(?:builds|community/build)/[0-9a-f-]{36}",path,re.I): return "showcase"
    return None

def traffic_source(ref,query):
    host=(urlsplit(ref).hostname or "").lower().rstrip(".")
    for label,domains in {
        "threads":("threads.com","threads.net"),
        "tiktok":("tiktok.com",),
        "youtube":("youtube.com","youtu.be"),
        "reddit":("reddit.com",),
        "eurobricks":("eurobricks.com",),
        "telegram":("t.me","telegram.org"),
        "vk":("vk.com","vk.ru"),
        "facebook":("facebook.com",),
        "instagram":("instagram.com",),
        "google":("google.com","google.ru"),
        "yandex":("yandex.ru","ya.ru"),
        "chatgpt":("chatgpt.com",),
        "internal":("bricklab-3d.ru",),
    }.items():
        if any(host==d or host.endswith("."+d) for d in domains): return label
    # Fixed allowlist only; a campaign is an attribution hint, not proof.
    utm=parse_qs(query,max_num_fields=40).get("utm_source",[""])[0].lower()
    if utm in ("threads","tiktok","youtube","reddit","eurobricks","telegram","vk","facebook","instagram","google","yandex","chatgpt","chatgpt.com"): return utm.replace(".com","")
    return "other" if host else "direct_unknown"

def traffic_report(lines,now=None):
    today=(now or datetime.datetime.now(TRAFFIC_MSK)).astimezone(TRAFFIC_MSK).date()
    first=today-datetime.timedelta(days=6)
    days=defaultdict(Counter)
    routes,sources=Counter(),Counter()
    matched=0
    for line in lines:
        match=TRAFFIC_LINE.match(line)
        if not match: continue
        matched+=1
        stamp,method,target,status,ref,ua=match.groups()
        if method!="GET" or len(target)>4096: continue
        try:
            parsed=urlsplit(target)
            route=traffic_route(parsed.path)
            if not route or parsed.netloc: continue
            day=datetime.datetime.strptime(stamp,"%d/%b/%Y:%H:%M:%S %z").astimezone(TRAFFIC_MSK).date()
            if day<first or day>today: continue
            if status.startswith("5"):
                days[day.isoformat()]["errors"]+=1
                continue
            if status not in ("200","304") or not ua or ua=="-" or TRAFFIC_BOT.search(ua): continue
            source=traffic_source(ref,parsed.query)
        except (ValueError,OverflowError):
            continue
        days[day.isoformat()]["pages"]+=1
        routes[route]+=1
        sources[source]+=1
    return {"matched_records":matched,"days":[{"day":d,"pages":c["pages"],"errors":c["errors"]} for d,c in sorted(days.items())],
            "page_requests":sum(routes.values()),"page_errors":sum(c["errors"] for c in days.values()),
            "routes":dict(routes),"sources":dict(sources)}

def traffic_snapshot(directory=pathlib.Path("/var/log/nginx")):
    dedicated=directory/"bricklab-access.log"
    shared=directory/"access.log"
    base=dedicated if dedicated.is_file() else shared
    scope="bricklab" if base==dedicated else "shared"
    if not base.is_file(): return {"available":False}
    # Newest rotations first; cap decompressed bytes, time and file count.
    partial=False
    limit=32*1024*1024
    deadline=time.monotonic()+3
    read=0
    files=[base]+[directory/(base.name+"."+str(n)+suffix) for n in range(1,9) for suffix in ("",".gz")]
    def lines():
        nonlocal partial,read
        for path in files:
            if not path.is_file(): continue
            try:
                opener=gzip.open if path.suffix==".gz" else open
                with opener(path,"rb") as f:
                    while True:
                        if time.monotonic()>deadline or read>=limit:
                            partial=True
                            return
                        line=f.readline(65537)
                        if not line: break
                        read+=len(line)
                        if len(line)>65536:
                            partial=True
                            return
                        yield line.decode("utf-8","replace")
            except (OSError,EOFError):
                partial=True
    report=traffic_report(lines())
    if not read or not report.pop("matched_records"): return {"available":False,"scope":scope}
    return {"available":True,"scope":scope,"partial":partial,**report}

def collect():
    data = {"timestamp": time.time()}
    vps = data["vps"] = {"cpu": cpu(), "api": health("http://127.0.0.1:8080/api/health"),
                         "https": health("https://bricklab-3d.ru/api/health")}
    mem = dict((k.rstrip(":"), int(v)) for k, v, *_ in
               (line.split() for line in pathlib.Path("/proc/meminfo").read_text().splitlines()))
    vps["ram_percent"] = round(100*(1-mem["MemAvailable"]/mem["MemTotal"]))
    vps["ram"] = str(vps["ram_percent"]) + "%"
    disk = shutil.disk_usage(ROOT)
    vps["disk_free_percent"] = round(100*disk.free/disk.total,1)
    vps["disk"] = f"{disk.free/2**30:.1f} GiB свободно / {disk.total/2**30:.1f} GiB"
    vps["uptime"] = str(int(float(pathlib.Path("/proc/uptime").read_text().split()[0])//3600)) + " ч"
    docker = data["docker"] = {}
    for service in ("bricklab", "db"):
        raw = run(["docker", "compose", "ps", "-a", "--format", "json", service])
        try:
            rows = json.loads(raw)
            if isinstance(rows, dict):
                rows = [rows]
        except (TypeError, ValueError):
            try:
                rows = [json.loads(line) for line in (raw or "").splitlines()]
            except ValueError:
                rows = []
        states = [str(row.get("State", "")) + " " + str(row.get("Health", "")) for row in rows]
        docker[service] = ", ".join(states)[:120] or "нет данных"
    docker["sql"] = "OK" if query("SELECT json_build_object('ok',true);").get("ok") else "ошибка"
    data["stats"] = query("""SELECT json_build_object(
        'users',(SELECT count(*) FROM bricklab.users),
        'verified',(SELECT count(*) FROM bricklab.users WHERE email_verified_at IS NOT NULL),
        'new_users',(SELECT count(*) FROM bricklab.users WHERE created_at>now()-interval '24 hours'),
        'profiles',(SELECT count(*) FROM bricklab.public_profiles),
        'builds',(SELECT count(*) FROM bricklab.public_builds),
        'build_reports',(SELECT count(*) FROM bricklab.community_build_reports WHERE resolved_at IS NULL),
        'comment_reports',(SELECT count(*) FROM bricklab.community_comment_reports WHERE resolved_at IS NULL),
        'bugs',(SELECT count(*) FROM bricklab.operator_bug_reports WHERE created_at>now()-interval '24 hours'));""")
    data["analytics"] = query("""SELECT json_build_object(
        'days',(SELECT json_agg(x ORDER BY x.day) FROM
          (SELECT d::date AS day,
             (SELECT count(*) FROM bricklab.users u WHERE u.created_at >= d AND u.created_at < d+interval '1 day') AS users,
             (SELECT count(*) FROM bricklab.public_builds b WHERE b.published_at >= d AND b.published_at < d+interval '1 day') AS builds
           FROM generate_series(date_trunc('day',now())-interval '6 days',date_trunc('day',now()),interval '1 day') d) x),
        'likes',(SELECT count(*) FROM bricklab.community_likes),
        'views',(SELECT count(*) FROM bricklab.community_events WHERE kind='view'),
        'downloads',(SELECT count(*) FROM bricklab.community_events WHERE kind='download'),
        'follows',(SELECT count(*) FROM bricklab.community_follows),
        'parts',(SELECT coalesce(sum(part_count),0) FROM bricklab.public_builds),
        'categories',(SELECT coalesce(json_agg(x),'[]'::json) FROM
           (SELECT category, count(*) AS count FROM bricklab.public_builds GROUP BY category ORDER BY count DESC LIMIT 8) x)
        );""")
    data["traffic"] = traffic_snapshot()
    data["funnel"] = query("""SELECT json_build_object('visit',count(*) FILTER(WHERE flags&1<>0),'editor',count(*) FILTER(WHERE flags&2<>0),'part',count(*) FILTER(WHERE flags&4<>0),'mechanism',count(*) FILTER(WHERE flags&8<>0),'registration',count(*) FILTER(WHERE flags&16<>0),'save',count(*) FILTER(WHERE flags&32<>0),'entry',count(*) FILTER(WHERE flags&64<>0)) FROM bricklab.funnel_sessions WHERE created_at>=now()-interval '7 days';""")
    data["admin"] = query("""SELECT json_build_object(
        'users', (SELECT coalesce(json_agg(x),'[]'::json) FROM
          (SELECT id, created_at::date AS day, email_verified_at IS NOT NULL AS verified, blocked_at IS NOT NULL AS blocked
           FROM bricklab.users ORDER BY created_at DESC,id LIMIT 5) x),
        'builds', (SELECT coalesce(json_agg(x),'[]'::json) FROM
          (SELECT public_id AS id, part_count AS parts, published_at::date AS day FROM bricklab.public_builds ORDER BY published_at DESC,public_id LIMIT 5) x),
        'bugs', (SELECT coalesce(json_agg(x),'[]'::json) FROM
          (SELECT id, created_at::date AS day FROM bricklab.operator_bug_reports ORDER BY created_at DESC,id LIMIT 5) x)
        );""")
    data["events"] = query("""SELECT json_build_object(
        'pending',count(*) FILTER (WHERE sent_at IS NULL),
        'retrying',count(*) FILTER (WHERE sent_at IS NULL AND attempts>0),
        'delivered',count(*) FILTER (WHERE sent_at IS NOT NULL AND last_error IS NULL))
        FROM bricklab.notification_outbox;""")
    data["events"]["timer"] = unit("bricklab-events.timer")
    data["backup"] = {"db": unit("bricklab-backup.service"), "config": unit("bricklab-config-backup.service")}
    try:
        stamp, status = pathlib.Path("/var/lib/bricklab-control-verification/result").read_text().split()
        if status in ("running","ok","failed"):
            data["backup"]["verification"] = status + " · " + datetime.datetime.fromtimestamp(int(stamp),datetime.timezone.utc).strftime("%d.%m.%Y %H:%M UTC")
    except (OSError,ValueError,OverflowError):
        pass
    commit = run(["git", "rev-parse", "HEAD"])
    data["release"] = {"commit": commit if commit and re.fullmatch(r"[0-9a-f]{40}", commit) else "нет данных"}
    data["release"]["job"] = unit("bricklab-control-release.service")
    try:
        approved = pathlib.Path("/etc/bricklab-backup/control-release.approved").read_text().strip().split()
        if len(approved)==2 and re.fullmatch(r"[a-f0-9]{40}",approved[0]) and int(approved[1])>time.time():
            data["release"]["approved"] = approved[0]
    except (OSError,ValueError):
        pass
    tracking = run(["git", "rev-parse", "--verify", "refs/remotes/origin/feature/cloud-migration"])
    if tracking and re.fullmatch(r"[0-9a-f]{40}", tracking):
        data["release"]["tracking"] = tracking
        behind = run(["git", "rev-list", "--count", "HEAD..refs/remotes/origin/feature/cloud-migration"])
        if behind is not None and behind.isdigit():
            data["release"]["behind"] = int(behind)
    status = run(["git", "status", "--porcelain", "--untracked-files=no"])
    if status is not None:
        data["release"]["worktree"] = "есть изменения" if status else "чисто (отслеживаемые файлы)"
    raw = run(["docker", "compose", "logs", "--no-color", "--tail", "200", "--since", "1h", "bricklab"])
    if raw is not None:
        lines = raw.splitlines()
        data["logs"] = {"lines": len(lines), "errors": sum(bool(re.search(r"\b(?:error|fatal|exception)\b", line, re.I)) for line in lines),
                        "warnings": sum(bool(re.search(r"\b(?:warn|warning)\b", line, re.I)) for line in lines)}
    data["automation"] = {"recovery": unit("bricklab-control-recovery.timer"), "maintenance": "пауза восстановления" if pathlib.Path("/etc/bricklab-backup/control-recovery.pause").exists() else "нет паузы"}
    ready=pathlib.Path("/etc/bricklab-backup/control-maintenance.enabled").is_file()
    active=pathlib.Path("/run/bricklab-control-maintenance/enabled").is_file()
    data["automation"].update(maintenance_ready=ready,maintenance_active=active)
    if active:
        data["automation"]["maintenance"]="публичный сайт на техработах"
    elif ready:
        data["automation"]["maintenance"]="публичный сайт открыт"
    try:
        upkeep = json.loads(pathlib.Path("/var/lib/bricklab-control-upkeep/status.json").read_text())
        if 0 <= time.time()-upkeep["at"] <= 900:
            data["upkeep"] = upkeep
            data["upkeep"]["cleanup_enabled"] = pathlib.Path("/etc/bricklab-backup/upkeep-cleanup.enabled").is_file()
    except (OSError, ValueError, KeyError, TypeError):
        pass
    data["finance"] = query("""SELECT json_build_object(
        'paid_24h',count(*) FILTER (WHERE paid_at>=now()-interval '24 hours'),
        'gross_24h',coalesce(sum(amount_kopecks) FILTER (WHERE paid_at>=now()-interval '24 hours'),0),
        'refunds_24h',count(*) FILTER (WHERE refunded_at>=now()-interval '24 hours'),
        'refund_amount_24h',coalesce(sum(amount_kopecks) FILTER (WHERE refunded_at>=now()-interval '24 hours'),0),
        'gross_7d',coalesce(sum(amount_kopecks) FILTER (WHERE paid_at>=now()-interval '7 days'),0),
        'refund_amount_7d',coalesce(sum(amount_kopecks) FILTER (WHERE refunded_at>=now()-interval '7 days'),0),
        'pending',count(*) FILTER (WHERE status='pending'),
        'receipts_pending',count(*) FILTER (WHERE status='succeeded' AND receipt_status='pending'))
        FROM bricklab.commerce_orders WHERE environment='live';""")
    data["audit"] = audit()
    data["timestamp"] = time.time()
    return data

def main():
    data = collect()
    tmp = DEST.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False))
    os.chown(tmp, 0, grp.getgrnam("bricklab-control").gr_gid)
    os.chmod(tmp, 0o640)
    tmp.replace(DEST)

if __name__ == "__main__":
    main()
