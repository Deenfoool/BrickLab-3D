"""Public workshop caretaker. No database, credentials, admin broker or chat transcript."""
import datetime
import json
import os
import pathlib
import random
import re
import time

CHAT_ID = -1005795239924
RESERVED_TOPICS = {1, 3, 4, 14}
SITE = "https://bricklab-3d.ru"
SEASON = SITE + "/championships/season-01"
MSK = datetime.timezone(datetime.timedelta(hours=3))
HELP = ("🧹 Я Завхоз BrickLab. За порядком слежу, чай наливаю, инженеров не кусаю.\n\n"
        "/tea - чай и перекур\n/joke - шутка мастерской\n/idea - мини-задание\n"
        "/dice - испытать удачу\n/rules - порядок в курилке\n/season - чемпионат\n"
        "/site - редактор\n/bug - как сообщить об ошибке\n/zavhoz - позвать меня.\n\n"
        "Можно ответить на моё сообщение. Я бот с готовыми репликами, не нейросеть.")
RULES = ("🧹 У нас всё просто: спорим о конструкциях, а не о людях. "
         "Рекламу и флуд оставляем за дверью. Ошибки обсуждаем спокойно. "
         "Чужие модели подписываем именем автора. Метлу держу наготове.")
BUG = ("🔧 Нашёл баг? В Bug Tracker пригодятся шаги воспроизведения, браузер, артикул детали "
       "и скриншот. Пароли и токены не тащи. Можно отправить отчёт из редактора.")
TEA = [
    "☕ Чай налил. Болты не кипяти, они железные.",
    "☕ Держи кружку. Перекур пять минут, потом снова инженерия.",
    "☕ Чай крепкий, как правильно установленная рама.",
    "☕ У нас чай бесплатный. За потерянные пины ответственности не несу.",
    "☕ Поставил чайник. Кто сегодня что собирает?",
]
JOKES = [
    "🧹 У инженера две проблемы: не хватает детали и деталь осталась лишняя. Обе возникают в одной сборке.",
    "Почему коробка передач молчит? Потому что переключилась на нейтраль и ушла в отпуск.",
    "В мастерской сказали: всё работает. Я спросил: а если повернуть? Наступила тишина.",
    "Пин упал на пол. Через десять минут нашли три других и смысл жизни.",
    "Настоящий конструктор не ошибается. Он выпускает ревизию номер два.",
    "Механизм почти готов. Осталось всего ничего: чтобы он заработал.",
    "Если инструкция закончилась, а детали нет - проверь под кружкой. Проверено завхозом.",
    "Сборка на тысячу деталей готова. Не забудь про самую важную операцию: сохранить.",
]
IDEAS = [
    "⚙️ Мини-вызов: соберите механизм, который превращает вращение в возвратно-поступательное движение.",
    "⚙️ Мини-вызов: попробуйте сделать компактное рулевое управление. Сколько деталей удалось сэкономить?",
    "⚙️ Мини-вызов: покажите необычное применение одной привычной детали.",
    "⚙️ Мини-вызов: сделайте рычаг, который приводит в движение два узла одновременно.",
    "⚙️ Мини-вызов: придумайте модель из 20 деталей или меньше. Должно хоть что-нибудь двигаться.",
    "⚙️ Мини-вызов: разработайте двухступенчатую передачу. Как проверите её работу?",
    "⚙️ Мини-вызов: соберите маленький кран. Не размер важен, а принцип работы.",
    "⚙️ Мини-вызов: придумайте, как передать вращение между двумя непараллельными осями.",
]
PROMPTS = [
    "🧹 Так, инженеры, перекур. Кто сегодня что строит? Показывайте, хоть одну балку.",
    "☕ Чайник поставил. Какой механизм вам дался тяжелее всего?",
    "🧹 Обход мастерской. Есть у кого модель, которая почти работает, но мешает одна мелочь?",
    "🧱 Вопрос от завхоза: Technic или классические кирпичики? Только без драки за верстак.",
    "🔧 Что полезнее в редакторе: новый инструмент или исправление старой ошибки? Обоснуйте.",
    "🧹 Смотрю, тихо. Кто-нибудь уже собрал механизм, которым гордится?",
    "⚙️ Какая деталь чаще всего спасает ваши конструкции?",
    "☕ Есть у кого идея для необычного автомобиля? Только не заставляйте меня толкать его вручную.",
    "🧹 Кто потерял мотивацию - ищите рядом с потерянными пинами. А если серьёзно, поделитесь своими маленькими победами.",
    "🔧 С каким узлом сложнее: подвеска, рулевое или коробка передач?",
    "🧱 Какую модель вы бы построили, если бы количество деталей не имело значения?",
    "🧹 Напоминание от завхоза: сохраняйте сборки. Даже гениальный механизм не переживёт забытое сохранение.",
    "☕ Расскажите, с чего началось ваше увлечение конструкторами.",
    "⚙️ Какой механизм в реальной технике хотелось бы повторить в BrickLab?",
    "🧹 Уборка прошла успешно. Теперь жду ваши инженерные истории: что получилось и что нет?",
    "🔧 Если бы можно было добавить одну деталь или один инструмент, что бы выбрали?",
    "☕ Время обменяться опытом. Как вы проверяете, что механизм действительно работает?",
    "🧱 Маленькие сборки тоже достойны внимания. Кто покажет самый компактный работающий узел?",
    "🧹 Перекур окончен? Ладно, не гоню. Какие планы на следующую сборку?",
    "⚙️ Что важнее для хорошей модели: внешний вид, надёжность или простота конструкции?",
]
COMMANDS = {"zavhoz","tea","joke","idea","dice","rules","season","site","bug","help"}
OWNER_COMMANDS = {"kurilka_on","kurilka_off","kurilka_status"}
# Advisory only. Regular hyperlinks, disagreement and ordinary profanity are not violations.
INVITE = re.compile(r"(?:https?://)?(?:t\.me|telegram\.me)/(?:\+[\w-]+|joinchat/[\w-]+)",re.I)
ADDRESS = re.compile(r"(?<!\w)завхоз(?:ыч|а|у|ом|е)?(?!\w)",re.I)
COMMAND = re.compile(r"^/([a-z_]+)(?:@([A-Za-z0-9_]+))?(?:\s.*)?$",re.S)

def command(text, username):
    match = COMMAND.fullmatch(text.strip())
    if not match:
        return None
    if match[2] and (not username or match[2].casefold()!=username.casefold()):
        return None
    return match[1]

def forum_topic(msg):
    chat=msg.get("chat",{})
    topic=msg.get("message_thread_id")
    if (chat.get("type")=="supergroup" and chat.get("id")==CHAT_ID and
        msg.get("is_topic_message") is True and type(topic) is int and
        1<topic<2**31 and topic not in RESERVED_TOPICS):
        return topic
    return None

def response(text, action, rng=random):
    if action in ("zavhoz","help"): return HELP
    if action=="tea": return rng.choice(TEA)
    if action=="joke": return rng.choice(JOKES)
    if action=="idea": return rng.choice(IDEAS)
    if action=="dice":
        n=rng.randint(1,6)
        return "🎲 Выпало "+str(n)+". "+("Вот это удача, инженер!" if n==6 else "Метла говорит: пробуй ещё.")
    if action=="rules": return RULES
    if action=="season": return "🏆 Расписание, правила и состояние чемпионата проверяй здесь:\n"+SEASON
    if action=="site": return "🧱 Верстак открыт здесь:\n"+SITE
    if action=="bug": return BUG
    if text.lstrip().startswith("/"): return None
    if re.search(r"\b(?:спасибо|благодарю|спс)\b",text,re.I):
        return rng.choice(["Всегда пожалуйста, инженер. 🧹","Не за что. Береги пальцы и детали.","На здоровье. Чайник ещё горячий."])
    if re.search(r"\b(?:привет|здравствуй|здорово|салют|добрый день|доброе утро)\b",text,re.I):
        return rng.choice(["🧹 Привет, инженер! Как дела у верстака?","Здорово! Что сегодня собираем?","Рад видеть. Чай будешь? /tea"])
    if re.search(r"чай|кофе|перекур",text,re.I): return rng.choice(TEA)
    if re.search(r"шут[кт]|анекдот|рассмеш",text,re.I): return rng.choice(JOKES)
    if re.search(r"иде[яию]|задани|вызов",text,re.I): return rng.choice(IDEAS)
    if re.search(r"конкурс|чемпионат|сезон",text,re.I): return response("", "season",rng)
    if re.search(r"ошибк|баг|сломал",text,re.I): return BUG
    if re.search(r"правил|порядок|метл",text,re.I): return RULES
    if re.search(r"сайт|редактор|где собирать",text,re.I): return response("","site",rng)
    return rng.choice(["🧹 Слушаю, инженер. Я завхоз, а не поисковик. /zavhoz подскажет, что умею.",
                       "Хм. Тут нужна коллективная инженерная мысль. Ребята, кто подскажет?",
                       "Сложный вопрос. Сам не выдумываю ответы. Зови коллег или набери /zavhoz."])

class Kurilka:
    def __init__(self,path,owner,bot_id,username="",clock=time.time,rng=random):
        self.path=pathlib.Path(path)
        self.owner=owner
        self.bot_id=bot_id
        self.username=username
        self.clock=clock
        self.rng=rng
        self.state={}
        self.recent={}
        self.last_response={}
        self.last_any=0
        self.last_warning=0
        self.observed_activity=0
        try:
            state=json.loads(self.path.read_text())
            if (isinstance(state,dict) and type(state.get("topic")) is int and
                1<state["topic"]<2**31 and state["topic"] not in RESERVED_TOPICS and
                type(state.get("enabled")) is bool and
                all(type(state.get(k)) is int and state[k]>=0 for k in
                    ("last_activity","last_post","last_reply","day_count","rotation")) and
                isinstance(state.get("day"),str)):
                self.state=state
                self.observed_activity=state["last_activity"]
        except (OSError,ValueError,TypeError):
            pass

    def save(self):
        tmp=self.path.with_suffix(".tmp")
        with open(tmp,"w",encoding="utf-8") as f:
            os.fchmod(f.fileno(),0o600)
            json.dump(self.state,f,ensure_ascii=False)
        tmp.replace(self.path)

    def private(self,call,text):
        call("sendMessage",{"chat_id":self.owner,"text":text,"protect_content":True})

    def send(self,call,text,reply=None,quiet=False):
        if not self.state.get("enabled"): return
        payload={"chat_id":CHAT_ID,"message_thread_id":self.state["topic"],
                 "text":text,"disable_notification":quiet,"link_preview_options":{"is_disabled":True}}
        if type(reply) is int and reply>0:
            payload["reply_parameters"]={"message_id":reply,"allow_sending_without_reply":False}
        call("sendMessage",payload)

    def handle(self,msg,call):
        sender=msg.get("from",{})
        uid=sender.get("id")
        if type(uid) is not int or uid<=0 or sender.get("is_bot") or msg.get("sender_chat"):
            return False
        chat=msg.get("chat",{})
        text=msg.get("text",msg.get("caption",""))
        if not isinstance(text,str): text=""
        text=text[:4096]
        action=command(text,self.username)
        topic=forum_topic(msg)
        now=int(self.clock())
        private_owner=uid==self.owner and chat.get("type")=="private" and chat.get("id")==self.owner
        # Never answer a backlog of old forum updates after downtime.
        if topic is not None and type(msg.get("date")) is int and now-msg["date"]>300:
            return True
        if action in OWNER_COMMANDS:
            if uid!=self.owner: return bool(topic)
            if action=="kurilka_on" and topic is not None:
                if self.state.get("topic")==topic and self.state.get("enabled"):
                    self.private(call,"Завхоз уже в этой теме. ID: "+str(topic))
                    return True
                self.state={"enabled":True,"topic":topic,"last_activity":now,"last_post":now,
                            "last_reply":0,"day":"","day_count":0,"rotation":self.rng.randrange(len(PROMPTS))}
                self.observed_activity=now
                self.recent.clear();self.last_response.clear()
                self.save()
                self.private(call,"🧹 Завхоз включён в теме "+str(topic)+". Проверь, что это Курилка.")
                self.send(call,"🧹 Так, народ, я Завхоз BrickLab. Чай здесь, метла у двери. /zavhoz - познакомиться.",quiet=True)
                return True
            if private_owner:
                if action=="kurilka_off":
                    if self.state:
                        self.state["enabled"]=False;self.save()
                    self.private(call,"Завхоз выключен. Публичные публикации и админ-бот работают отдельно.")
                elif action=="kurilka_status":
                    self.private(call,"Завхоз: "+("включён" if self.state.get("enabled") else "выключен")+
                                 "\nТема: "+str(self.state.get("topic","не назначена"))+
                                 "\nАвтосообщений за сохранённый день: "+str(self.state.get("day_count",0)))
                else:
                    self.private(call,"Для включения отправь /kurilka_on прямо в теме Курилка.")
                return True
            return bool(topic)
        if not self.state.get("enabled") or topic!=self.state.get("topic"):
            return False
        # The bot stores only aggregate timing/counters, not conversation text.
        self.observed_activity=now
        if now-self.state["last_activity"]>=300:
            self.state["last_activity"]=now;self.save()
        # In-memory timestamps only; bounded and discarded on restart.
        if len(self.recent)>=1024 and uid not in self.recent:
            self.recent.clear()
        recent=[t for t in self.recent.get(uid,[]) if now-t<=12]
        recent.append(now);self.recent[uid]=recent[-6:]
        if len(self.last_response)>=1024 and uid not in self.last_response:
            self.last_response.clear()
        addressed=(action in COMMANDS or (not text.lstrip().startswith("/") and
                    (ADDRESS.search(text) or
                     (self.username and re.search(r"(?<!\w)@"+re.escape(self.username)+r"(?!\w)",text,re.I)) or
                     msg.get("reply_to_message",{}).get("from",{}).get("id")==self.bot_id)))
        warning=uid!=self.owner and (len(recent)>=6 or INVITE.search(text)) and now-self.last_warning>=600
        if not addressed and not warning: return True
        mid=msg.get("message_id")
        if type(mid) is not int or mid<=self.state["last_reply"]: return True
        if now-self.last_any<5 or now-self.last_response.get(uid,0)<30: return True
        if warning:
            answer=("🧹 Инженеры, без потока сообщений и сторонних приглашений, пожалуйста. "
                    "Дайте другим спокойно поговорить.")
        else:
            answer=response(text,action,self.rng)
        if not answer: return True
        self.last_any=now;self.last_response[uid]=now
        if warning:self.last_warning=now
        self.state["last_reply"]=mid
        self.state["last_activity"]=now
        # Reserve before network send, preventing an ambiguous delivery replay.
        self.save()
        self.send(call,answer,reply=mid,quiet=bool(warning))
        return True

    def tick(self,call):
        if not self.state.get("enabled"): return
        now=int(self.clock())
        dt=datetime.datetime.fromtimestamp(now,MSK)
        if not 9<=dt.hour<21: return
        if now-max(self.observed_activity,self.state["last_activity"])<5400 or now-self.state["last_post"]<21600: return
        day=dt.date().isoformat()
        count=self.state["day_count"] if self.state["day"]==day else 0
        if count>=2:return
        i=self.state["rotation"]%len(PROMPTS)
        self.state.update(last_post=now,day=day,day_count=count+1,rotation=(i+1)%len(PROMPTS))
        self.save()
        self.send(call,PROMPTS[i],quiet=True)
