#!/usr/bin/env python3
"""Host-only Telegram outbox dispatcher. Never prints bot credentials or message bodies."""
import argparse
import datetime
import fcntl
import json
import os
import re
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = "/opt/bricklab-cloud"
CONFIG = "/etc/bricklab-backup/telegram.json"
ORIGIN = "https://bricklab-3d.ru"
PUBLIC_CONFIG = "/etc/bricklab-backup/community-telegram.json"
SEASON_URL = ORIGIN + "/championships/season-01"
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
KINDS = {"registration","profile","build","build_update","build_report","comment_report",
         "test_paid","test_mismatch","moderation","bug","daily","milestone","engineering_entry","engineering_appeal","engineering_finalized","referral_claim"}
CATEGORY = {"vehicles":"Транспорт","mechanisms":"Механизмы","architecture":"Архитектура","robots":"Роботы","other":"Другое"}
REASON = {"spam":"Спам","abuse":"Оскорбления","copyright":"Авторские права","other":"Другое"}

class DeliveryError(Exception):
    def __init__(self, code, delay=0):
        self.code, self.delay = code, delay

def config():
    with open(CONFIG, "r", encoding="utf-8") as file:
        info = os.fstat(file.fileno())
        if info.st_uid != 0 or stat.S_IMODE(info.st_mode) & 0o077:
            raise RuntimeError("config_permissions")
        c = json.load(file)
    if not re.fullmatch(r"\d+:[A-Za-z0-9_-]{20,}", str(c.get("token",""))):
        raise RuntimeError("invalid_token")
    if not re.fullmatch(r"[1-9][0-9]{0,18}", str(c.get("chat_id",""))):
        raise RuntimeError("invalid_chat_id")
    # Optional separate settings. Existing monitor config needs no modification.
    settings = "/etc/bricklab-backup/events.json"
    try:
        with open(settings, encoding="utf-8") as file:
            options = json.load(file)
    except FileNotFoundError:
        options = {}
    disabled = options.get("disabled", [])
    if not isinstance(disabled, list) or not all(x in KINDS for x in disabled):
        raise RuntimeError("invalid_disabled_events")
    c["disabled"] = set(disabled)
    return c

def db(sql):
    # Credentials remain in the existing db container environment, not argv/logs.
    result = subprocess.run(["docker","compose","exec","-T","db","sh","-c",
        'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -qAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -U bricklab_admin -d bricklab'],
        input=sql, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        cwd=ROOT, timeout=20)
    if result.returncode:
        raise RuntimeError("database_query_failed")
    return result.stdout.strip()

def clean(value, limit=120):
    s = str(value or "—")
    s = re.sub(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", " ", s)
    s = re.sub(r"https?://\S+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[скрыто]", s)
    return s[:limit]

def link(path, value):
    return ORIGIN + path + value if isinstance(value,str) and UUID.fullmatch(value) else None

def message(event):
    kind, p = event["kind"], event["payload"]
    buttons = []
    def add(title, url):
        if url: buttons.append([{"text": title, "url": url}])
    def n(key): return int(p.get(key) or 0)
    if kind == "registration":
        body = "👤 Новый аккаунт BrickLab\nПочта: " + ("подтверждена" if p.get("verified") else "не подтверждена")
        body += "\nВсего аккаунтов: " + str(n("total"))
        # Do not export private display name or email; operator views the authorized card.
        add("Открыть аккаунт",link("/#account/admin/user/",p.get("userId")))
        add("Публичный профиль",link("/#community/profile/",p.get("profileId")))
    elif kind == "profile":
        body = "🪪 Новый публичный профиль\n" + clean(p.get("name"))
        add("Открыть профиль",link("/#community/profile/",p.get("profileId")))
    elif kind in ("build","build_update"):
        body = ("🧱 Новая сборка" if kind=="build" else "🔄 Новая версия сборки")
        body += "\n"+clean(p.get("title"))+"\nАвтор: "+clean(p.get("author"))
        body += "\nКатегория: "+CATEGORY.get(p.get("category"),"Другое")
        body += f"\nДеталей: {n('parts')} · версия {n('revision')}\nСкачивание: "+("разрешено" if p.get("download") else "запрещено")
        add("Открыть сборку",link("/#community/build/",p.get("buildId")))
        add("Профиль автора",link("/#community/profile/",p.get("profileId")))
        if n("images")>0:
            url=link("/api/community/build/",p.get("buildId"))
            add("Обложка сборки",url+"/image/0" if url else None)
    elif kind in ("build_report","comment_report"):
        body = ("🚩 Жалоба на сборку" if kind=="build_report" else "🚩 Жалоба на комментарий")
        body += "\nПричина: "+REASON.get(p.get("reason"),"Другое")
        add("Открыть жалобы",ORIGIN+"/#account/admin/"+("build-reports" if kind=="build_report" else "reports"))
        add("Сборка",link("/#community/build/",p.get("buildId")))
    elif kind == "test_paid":
        body = f"🧪 ТЕСТОВАЯ оплата Robokassa\nЗаказ #{n('invoice')}\nТема: {clean(p.get('sku'))}\nСумма: {n('kopecks')//100}.{n('kopecks')%100:02d} ₽\nНе реальная выручка."
        add("BrickLab Finance",ORIGIN+"/#store")
    elif kind == "test_mismatch":
        body = f"⚠️ Тестовая оплата: несоответствие заказа #{n('invoice')}\nПокупка не подтверждена."
        add("BrickLab Finance",ORIGIN+"/#store")
    elif kind == "moderation":
        body = "🛡 Действие модерации\n"+clean(p.get("action"))
        add("Журнал действий",ORIGIN+"/#account/admin/audit")
    elif kind == "bug":
        body = "🐞 Новый баг-репорт\nОписание доступно только в админ-панели."
        add("Открыть отчёт",link("/#account/admin/bug/",p.get("reportId")))
    elif kind in ("engineering_entry","engineering_appeal","engineering_finalized","referral_claim"):
        body = {"engineering_entry":"🏆 Новая конкурсная заявка BrickLab","engineering_appeal":"⚖ Новая апелляция чемпионата","engineering_finalized":"🏁 Итоги чемпионата зафиксированы","referral_claim":"👥 Новое приглашение на проверку"}[kind]
        body += "\nПодробности доступны только в защищённой админ-панели."
        add("Открыть управление",ORIGIN+("/#account/admin/referrals" if kind=="referral_claim" else "/#account/admin/season"))
    elif kind == "milestone":
        body = f"🎉 BrickLab достиг {n('target')} аккаунтов!\nВсего сейчас: {n('total')}"
        add("Статистика",ORIGIN+"/#account/admin/overview")
    elif kind == "daily":
        body = f"📊 BrickLab · сводка за {clean(p.get('day'),10)}\n"
        body += f"Новые аккаунты: {n('newUsers')}\nВсего аккаунтов: {n('totalUsers')}\nПодтверждено: {n('verified')}\nПубличные профили: {n('profiles')}\nПубличные сборки: {n('builds')}\nНовые сборки: {n('newBuilds')}\nКомментарии: {n('comments')}\nНеразобранные жалобы: {n('reports')}\nТестовые оплаты: {n('testPaid')}\nВсего уникальных реакций: {n('likes')}\nПросмотров: {n('views')} · скачиваний: {n('downloads')}\nПодписок: {n('follows')}"
        add("Администрирование",ORIGIN+"/#account/admin/overview")
    else:
        raise RuntimeError("unknown_event")
    stamp=datetime.datetime.fromisoformat(event["created_at"]).astimezone(datetime.timezone(datetime.timedelta(hours=3))).strftime("%d.%m.%Y %H:%M МСК")
    return {"text":body+"\n\n"+stamp, "reply_markup":{"inline_keyboard":buttons},
            "link_preview_options":{"is_disabled":True}, "protect_content":True,
            "disable_notification":kind in ("daily","build_update","moderation")}

def deliver(c, payload):
    data=json.dumps({"chat_id":c["chat_id"],**payload},ensure_ascii=False).encode()
    request=urllib.request.Request("https://api.telegram.org/bot"+c["token"]+"/sendMessage",
                                   data=data,headers={"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(request,timeout=12) as response:
            answer=json.load(response)
        if answer.get("ok") is not True:
            raise DeliveryError("telegram_rejected")
    except urllib.error.HTTPError as e:
        delay=0
        if e.code==429:
            try: delay=int(json.loads(e.read(8192)).get("parameters",{}).get("retry_after",0))
            except Exception: pass
        raise DeliveryError("http_"+str(e.code), min(86400,max(0,delay))) from None
    except (OSError,ValueError):
        raise DeliveryError("network_or_response") from None

def run(c):
    db("SELECT bricklab.prepare_notification_digest();")
    rows=db("""SELECT json_build_object('id',o.id,'kind',o.kind,'created_at',o.created_at,'attempts',o.attempts,
     'payload',CASE WHEN o.kind='registration' THEN o.payload||jsonb_build_object(
       'verified',EXISTS(SELECT 1 FROM bricklab.users u WHERE u.id=(o.payload->>'userId')::uuid AND u.email_verified_at IS NOT NULL),
       'total',(SELECT count(*) FROM bricklab.users),
       'profileId',(SELECT public_id FROM bricklab.public_profiles WHERE user_id=(o.payload->>'userId')::uuid))
       ELSE o.payload END)::text
     FROM bricklab.notification_outbox o WHERE sent_at IS NULL AND next_attempt<=now()
     ORDER BY id LIMIT 20;""")
    for line in rows.splitlines():
        event=json.loads(line)
        ident=int(event["id"])
        if event["kind"] in c["disabled"]:
            db(f"UPDATE bricklab.notification_outbox SET sent_at=now(),last_error='disabled' WHERE id={ident};")
            continue
        try:
            deliver(c,message(event))
        except DeliveryError as e:
            delay=max(e.delay,min(3600,60*2**min(6,int(event["attempts"]))))
            code=e.code if re.fullmatch(r"[a-z0-9_]+",e.code) else "delivery_failed"
            db(f"UPDATE bricklab.notification_outbox SET attempts=attempts+1,next_attempt=now()+{delay}*interval '1 second',last_error='{code}' WHERE id={ident};")
            print("Telegram delivery delayed: "+code, file=sys.stderr)
            return 1
        db(f"UPDATE bricklab.notification_outbox SET sent_at=now(),last_error=NULL WHERE id={ident};")
        time.sleep(0.1)
    db("""DELETE FROM bricklab.notification_outbox WHERE sent_at<now()-interval '30 days';
       DELETE FROM bricklab.operator_bug_reports WHERE created_at<now()-interval '90 days';""")
    return 0


def validate_public_config(value):
    if not isinstance(value,dict) or set(value)!={"chat_id","builds_topic","season_topic","devlog_topic"}:
        raise RuntimeError("invalid_public_config")
    chat=value["chat_id"]
    topics=[value[k] for k in ("builds_topic","season_topic","devlog_topic")]
    if type(chat) is not int or not re.fullmatch(r"-100[0-9]{4,16}",str(chat)):
        raise RuntimeError("public_supergroup_required")
    if any(type(x) is not int or not 1<x<2**31 for x in topics) or len(set(topics))!=3:
        raise RuntimeError("invalid_public_topics")
    return dict(value)

def public_config():
    try:
        with open(PUBLIC_CONFIG,encoding="utf-8") as file:
            info=os.fstat(file.fileno())
            if info.st_uid!=0 or not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode)&0o077:
                raise RuntimeError("public_config_permissions")
            return validate_public_config(json.load(file))
    except FileNotFoundError:
        return None

def public_clean(value, limit=120):
    return clean(value,limit).replace("—","-").replace("–","-")

def public_message(kind,p,routing):
    # This function deliberately does not accept an administrative event or payload.
    if kind not in {"build","entry","winner","start","reminder7","reminder3","reminder1","close","results","release"}:
        raise RuntimeError("unsupported_public_event")
    thread=routing["builds_topic"] if kind=="build" else routing["devlog_topic"] if kind=="release" else routing["season_topic"]
    buttons=[]
    def add(title,url):
        if url: buttons.append([{"text":title,"url":url}])
    image=None
    if kind in {"build","entry","winner"}:
        heading={"build":"🧱 Новая работа в BrickLab 3D","entry":"🏆 Season 01 | Новая конкурсная работа","winner":"🏆 Season 01 | Призовое место"}[kind]
        if kind=="winner":
            rank=int(p.get("rank") or 0)
            if rank not in (1,2,3): raise RuntimeError("invalid_public_rank")
            heading=["🥇","🥈","🥉"][rank-1]+f" Season 01 | {rank} место"
        title=public_clean(p.get("title"))
        author=public_clean(p.get("author"),80)
        body=heading+"\n\n"+title+"\nАвтор: "+author+f"\nДеталей: {int(p.get('parts') or 0)}"
        if kind=="build":
            body+="\nКатегория: "+CATEGORY.get(p.get("category"),"Другое")
        if kind=="winner":
            body+=f"\nИтоговая оценка: {int(p.get('total') or 0)}/1000"
        if p.get("description"):
            body+="\n\n"+public_clean(p["description"],360)
        build=link("/#community/build/",p.get("buildId"))
        if build: add("Открыть сборку",build)
        if kind!="build": add("Перейти к чемпионату",SEASON_URL)
        add("Мастерская автора",link("/#community/profile/",p.get("profileId")))
        if p.get("cover") is True and kind!="build":
            url=link("/api/championships/season-01/entries/",p.get("entryId"))
            if url: image=url+"/cover"
        if not image and int(p.get("images") or 0)>0:
            url=link("/api/community/build/",p.get("buildId"))
            if url: image=url+"/image/0"
        if image: add("Обложка модели",image)
    elif kind=="release":
        body="🚀 Обновление BrickLab 3D\n\n"+public_clean(p.get("title"))+"\n\n"+public_clean(p.get("description"),500)
        add("Открыть BrickLab 3D",ORIGIN+"/")
    elif kind=="results":
        body="🏆 BRICKLAB ENGINEERING LEAGUE\nSEASON 01 | Итоги зафиксированы"
        for w in p.get("winners",[])[:3]:
            rank=int(w.get("rank") or 0)
            if rank not in (1,2,3): continue
            body+="\n\n"+["🥇","🥈","🥉"][rank-1]+f" {rank} место - "+public_clean(w.get("author"),80)+"\n"+public_clean(w.get("title"))+f"\n{int(w.get('total') or 0)}/1000"
        body+="\n\nПолная таблица результатов и статус наград доступны на сайте."
        add("Смотреть результаты",SEASON_URL)
    else:
        body="🏆 BRICKLAB ENGINEERING LEAGUE\nSEASON 01 | Инженерия без границ\n\n"
        body+={"start":"Первый сезон открыт! Приём конкурсных работ начался.","reminder7":"До завершения приёма работ осталось не более 7 дней.","reminder3":"До завершения приёма работ осталось не более 3 дней.","reminder1":"До завершения приёма работ остались последние 24 часа.","close":"Приём конкурсных работ завершён. Начинается этап оценки."}[kind]
        if kind!="close":
            stamp=datetime.datetime.fromisoformat(p["close"]).astimezone(datetime.timezone(datetime.timedelta(hours=3)))
            body+="\nСрок подачи: "+(stamp-datetime.timedelta(seconds=1)).strftime("%d.%m.%Y %H:%M МСК")+"\nУчастие бесплатное."
        add("Страница чемпионата",SEASON_URL)
    body=body.replace("—","-").replace("–","-")
    payload={"message_thread_id":thread,"reply_markup":{"inline_keyboard":buttons}}
    if image:
        # Keep captions below Telegram's 1024 UTF-16 unit limit.
        caption=body.encode("utf-16-le")[:1900].decode("utf-16-le",errors="ignore")
        return "sendPhoto",{**payload,"photo":image,"caption":caption}
    return "sendMessage",{**payload,"text":body,"link_preview_options":{"is_disabled":True}}

def public_api(c,routing,method,payload):
    # Never use the administrator chat ID for public delivery, nor arbitrary
    # caller-supplied chat IDs or API methods.
    if method not in {"sendMessage","sendPhoto"} or payload.get("message_thread_id") not in {routing[k] for k in ("builds_topic","season_topic","devlog_topic")} or "chat_id" in payload:
        raise RuntimeError("unsafe_public_destination")
    data=json.dumps({**payload,"chat_id":routing["chat_id"]},ensure_ascii=False).encode()
    request=urllib.request.Request("https://api.telegram.org/bot"+c["token"]+"/"+method,data=data,headers={"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(request,timeout=12) as response:
            answer=json.load(response)
        if answer.get("ok") is not True:
            raise DeliveryError("network_or_response")
        mid=answer.get("result",{}).get("message_id")
        if type(mid) is not int or mid<=0:
            raise DeliveryError("network_or_response")
        return mid
    except urllib.error.HTTPError as e:
        delay=0
        if e.code==429:
            try: delay=int(json.loads(e.read(8192)).get("parameters",{}).get("retry_after",0))
            except Exception: pass
        raise DeliveryError("http_"+str(e.code),min(86400,max(0,delay))) from None
    except (OSError,ValueError,TypeError,AttributeError):
        raise DeliveryError("network_or_response") from None

def public_deliver(c,routing,kind,payload):
    method,data=public_message(kind,payload,routing)
    try:
        return public_api(c,routing,method,data)
    except DeliveryError as exc:
        # A definite 400 rejection permits a single fallback. Timeouts and 5xx
        # are ambiguous and MUST NOT result in a second public post.
        if method!="sendPhoto" or exc.code!="http_400": raise
        fallback={"message_thread_id":data["message_thread_id"],"reply_markup":data["reply_markup"],"text":data["caption"],"link_preview_options":{"url":data["photo"],"prefer_large_media":True,"show_above_text":True}}
        return public_api(c,routing,"sendMessage",fallback)

def run_public(c,routing):
    # Separate flock protects this worker; a crash between send and acknowledge
    # leaves a sending row. Preserve it as uncertain instead of creating duplicates.
    db("UPDATE bricklab.community_telegram_outbox SET state='uncertain',last_error='interrupted' WHERE state='sending';")
    db("SELECT bricklab.prepare_community_telegram();")
    rows=db("""SELECT json_build_object('id',id,'kind',kind,'attempts',attempts)::text
      FROM bricklab.community_telegram_outbox WHERE state='pending' AND next_attempt<=now()
      ORDER BY id LIMIT 8;""")
    failed=False
    for line in rows.splitlines():
        item=json.loads(line); ident=int(item["id"]); kind=item["kind"]
        raw=db(f"SELECT coalesce(bricklab.community_telegram_payload({ident}),'null'::jsonb)::text;")
        p=json.loads(raw)
        if p is None:
            db(f"UPDATE bricklab.community_telegram_outbox SET state='skipped',last_error='not_public_or_expired' WHERE id={ident} AND state='pending';")
            continue
        db(f"UPDATE bricklab.community_telegram_outbox SET state='sending',attempts=attempts+1 WHERE id={ident} AND state='pending';")
        try:
            mid=public_deliver(c,routing,kind,p)
        except DeliveryError as exc:
            code=exc.code if re.fullmatch(r"[a-z0-9_]+",exc.code) else "delivery_failed"
            if code=="http_429":
                delay=max(60,min(86400,exc.delay))
                db(f"UPDATE bricklab.community_telegram_outbox SET state='pending',next_attempt=now()+{delay}*interval '1 second',last_error='{code}' WHERE id={ident};")
                return 1
            state="failed" if code in {"http_400","http_401","http_403","http_404"} else "uncertain"
            db(f"UPDATE bricklab.community_telegram_outbox SET state='{state}',last_error='{code}' WHERE id={ident};")
            print("Public Telegram delivery requires review: "+code,file=sys.stderr)
            # Do not keep sending to a misconfigured destination.
            if state=="failed": return 1
            failed=True
            continue
        db(f"UPDATE bricklab.community_telegram_outbox SET state='sent',message_id={int(mid)},last_error=NULL WHERE id={ident};")
        time.sleep(0.1)
    return int(failed)



def history_at(sha):
    if not re.fullmatch(r"[a-f0-9]{40}",sha): raise RuntimeError("invalid_release_sha")
    r=subprocess.run(["git","show",sha+":src/menu/home-hub.js"],cwd=ROOT,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,check=True)
    m=re.search(r"\bconst releaseHistory\s*=\s*(\[\s*\n[\s\S]*?\n\s*\])",r.stdout)
    if not m: raise RuntimeError("release_history_missing")
    data=json.loads(m.group(1))
    if not isinstance(data,list) or any(not isinstance(e,list) or len(e)!=6 or not all(isinstance(v,str) for v in e) for e in data):
        raise RuntimeError("invalid_release_history")
    return data

def queue_release(previous,target):
    # The deployment script calls this only after production health/API/asset
    # smoke checks. Refuse a branch head different from the deployed target.
    if not all(re.fullmatch(r"[a-f0-9]{40}",s) for s in (previous,target)):
        raise RuntimeError("invalid_release_sha")
    head=subprocess.run(["git","rev-parse","HEAD"],cwd=ROOT,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10,check=True).stdout.strip()
    if head!=target: raise RuntimeError("release_head_mismatch")
    old={e[2].casefold() for e in history_at(previous)}
    new=[e for e in history_at(target) if e[2].casefold() not in old]
    if not new: return
    p={"title":new[0][2][:120],"description":("\n".join(e[2]+": "+e[3] for e in new[:5]))[:500]}
    encoded=json.dumps(p,ensure_ascii=False).encode("utf-8").hex()
    db("INSERT INTO bricklab.community_telegram_outbox(event_key,kind,public_payload) VALUES('release:"+target+"','release',convert_from(decode('"+encoded+"','hex'),'UTF8')::jsonb) ON CONFLICT(event_key) DO NOTHING;")



def configure_public(values):
    if os.geteuid()!=0: raise RuntimeError("root_required")
    routing=validate_public_config(dict(zip(("chat_id","builds_topic","season_topic","devlog_topic"),map(int,values))))
    c=config()
    data=json.dumps({"chat_id":routing["chat_id"]}).encode()
    request=urllib.request.Request("https://api.telegram.org/bot"+c["token"]+"/getChat",data=data,headers={"Content-Type":"application/json"},method="POST")
    try:
        with urllib.request.urlopen(request,timeout=12) as response:
            answer=json.load(response)
    except Exception:
        raise RuntimeError("public_chat_verification_failed") from None
    chat=answer.get("result",{})
    if answer.get("ok") is not True or chat.get("id")!=routing["chat_id"] or chat.get("type")!="supergroup" or chat.get("is_forum") is not True or chat.get("username","").lower()!="br1icklab":
        raise RuntimeError("expected_br1icklab_forum")
    import tempfile
    fd,tmp=tempfile.mkstemp(prefix=".community-telegram-",dir=os.path.dirname(PUBLIC_CONFIG))
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as file:
            json.dump(routing,file,ensure_ascii=False)
            file.write("\n")
        os.replace(tmp,PUBLIC_CONFIG)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
    print("Public Telegram routing saved; verify all three topics with --test-public.")


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--test",action="store_true")
    parser.add_argument("--status",action="store_true")
    parser.add_argument("--public",action="store_true")
    parser.add_argument("--test-public",action="store_true")
    parser.add_argument("--public-status",action="store_true")
    parser.add_argument("--queue-release",nargs=2,metavar=("PREVIOUS","TARGET"))
    parser.add_argument("--configure-public",nargs=4,metavar=("CHAT","BUILDS","SEASON","DEVLOG"))
    args=parser.parse_args()
    try:
        if args.configure_public:
            configure_public(args.configure_public)
            return 0
        if args.queue_release:
            queue_release(*args.queue_release)
            return 0
        if args.public_status:
            print(db("SELECT coalesce(jsonb_object_agg(state,n),'{}'::jsonb) FROM (SELECT state,count(*) n FROM bricklab.community_telegram_outbox GROUP BY state) x;"))
            return 0
        if args.public or args.test_public:
            routing=public_config()
            if routing is None:
                if args.test_public: raise RuntimeError("public_config_missing")
                return 0
            c=config()
            with open("/run/lock/bricklab-community-telegram.lock","a") as lock:
                try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                except BlockingIOError: return 1 if args.test_public else 0
                if args.test_public:
                    for key in ("builds_topic","season_topic","devlog_topic"):
                        public_api(c,routing,"sendMessage",{"message_thread_id":routing[key],"text":"✅ BrickLab 3D: тема подключена.","disable_notification":True})
                    print("Public Telegram test delivered")
                    return 0
                return run_public(c,routing)
        if args.status:
            print(db("SELECT json_build_object('pending',count(*) FILTER (WHERE sent_at IS NULL),'delivered',count(*) FILTER (WHERE sent_at IS NOT NULL AND last_error IS NULL),'disabled',count(*) FILTER (WHERE last_error='disabled'),'retrying',count(*) FILTER (WHERE sent_at IS NULL AND attempts>0),'oldestPending',min(created_at) FILTER (WHERE sent_at IS NULL)) FROM bricklab.notification_outbox;"))
            return 0
        c=config()
        with open("/run/lock/bricklab-events.lock","a") as lock:
            try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError: return 0
            if args.test:
                deliver(c,{"text":"✅ BrickLab Events: Telegram-канал подключён.","protect_content":True})
                print("Telegram test delivered")
                return 0
            return run(c)
    except DeliveryError as e:
        print("Telegram test failed: "+e.code,file=sys.stderr)
    except Exception as e:
        # Never log exception repr/URL, as these can contain the bot token.
        print("BrickLab Events failed: "+type(e).__name__,file=sys.stderr)
    return 1

if __name__=="__main__":
    sys.exit(main())
