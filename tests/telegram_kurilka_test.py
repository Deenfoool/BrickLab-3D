import importlib.util
import pathlib
import random
import tempfile
import unittest
import datetime

ROOT=pathlib.Path(__file__).resolve().parents[1]
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
k=load("kurilka","scripts/bricklab_kurilka.py")
control=load("control","scripts/bricklab-control.py")

class Tests(unittest.TestCase):
    def setUp(self):
        self.dir=tempfile.TemporaryDirectory();self.addCleanup(self.dir.cleanup)
        self.path=pathlib.Path(self.dir.name)/"state.json"
        self.now=int(datetime.datetime(2026,12,1,9,0,tzinfo=k.MSK).timestamp())
        self.bot=k.Kurilka(self.path,42,99,"bricklab_test_bot",lambda:self.now,random.Random(1))
        self.calls=[]
    def call(self,*args):self.calls.append(args)
    def msg(self,text,uid=42,topic=8,chat=k.CHAT_ID,mid=1):
        return {"chat":{"id":chat,"type":"supergroup"},"from":{"id":uid},"is_topic_message":True,"message_thread_id":topic,"message_id":mid,"text":text}
    def private(self,text,uid=42):
        return {"chat":{"id":uid,"type":"private"},"from":{"id":uid},"message_id":1,"text":text}
    def enable(self):
        self.bot.handle(self.msg("/kurilka_on"),self.call)
        self.assertTrue(self.bot.state["enabled"])
        self.assertEqual(self.calls[0][1]["chat_id"],42)
        self.assertEqual(self.calls[1][1]["message_thread_id"],8)
        self.calls.clear()
    def test_owner_and_topic_guard(self):
        for m in (self.msg("/kurilka_on",43),self.msg("/kurilka_on",topic=14),self.msg("/kurilka_on",chat=-1001234567890),self.msg("/kurilka_on@otherbot")):
            self.bot.handle(m,self.call)
        self.assertEqual(self.calls,[]);self.assertFalse(self.path.exists())
        self.enable()
        self.bot.handle(self.msg("/tea",43,topic=3,mid=2),self.call)
        self.assertEqual(self.calls,[])
        self.bot.handle(self.private("/kurilka_off",43),self.call)
        self.assertTrue(self.bot.state["enabled"])
        self.bot.handle(self.private("/kurilka_off"),self.call)
        self.assertFalse(self.bot.state["enabled"])
    def test_commands_and_rate_limit(self):
        self.enable()
        self.bot.handle(self.msg("/tea@bricklab_test_bot",43,mid=2),self.call)
        self.assertEqual(len(self.calls),1)
        self.assertEqual(self.calls[0][1]["chat_id"],k.CHAT_ID)
        self.assertEqual(self.calls[0][1]["reply_parameters"]["message_id"],2)
        self.bot.handle(self.msg("/joke",43,mid=3),self.call)
        self.now+=31
        self.bot.handle(self.msg("/tea@otherbot",43,mid=4),self.call)
        self.assertEqual(len(self.calls),1)
        self.bot.handle(self.msg("Завхоз, спасибо",43,mid=5),self.call)
        self.assertEqual(len(self.calls),2)
        self.assertNotIn("спасибо",self.path.read_text())
        self.now+=31
        self.bot.handle(self.msg("Завхоз, спасибо",43,mid=5),self.call)
        self.assertEqual(len(self.calls),2)
    def test_reply_and_private_admin_isolation(self):
        self.enable()
        m=self.msg("чай",43,mid=3);m["reply_to_message"]={"from":{"id":99}}
        control.handle({"message":m},42,self.call,kurilka=self.bot)
        self.assertEqual(len(self.calls),1);self.calls.clear()
        self.now+=60
        for txt in ("/status","/menu","/restart","/kurilka_off","/kurilka_on@otherbot"):
            control.handle({"message":self.msg(txt,43,mid=5)},42,self.call,kurilka=self.bot)
        control.handle({"callback_query":{"id":"a","from":{"id":42},"message":self.msg("",mid=9),"data":"act:restart"}},42,self.call,kurilka=self.bot)
        self.assertEqual(self.calls,[])
    def test_schedule_quiet_hours_and_restart(self):
        self.enable()
        self.bot.tick(self.call);self.assertEqual(self.calls,[])
        self.now+=6*3600
        self.bot.tick(self.call);self.assertEqual(len(self.calls),1)
        self.assertTrue(self.calls[0][1]["disable_notification"])
        restored=k.Kurilka(self.path,42,99,"bricklab_test_bot",lambda:self.now)
        restored.tick(self.call);self.assertEqual(len(self.calls),1)
        self.now+=6*3600
        restored.tick(self.call);self.assertEqual(len(self.calls),1)
        self.now+=12*3600
        restored.handle(self.msg("обычное сообщение",43,mid=9),self.call)
        restored.tick(self.call);self.assertEqual(len(self.calls),1)
        self.now+=5400
        restored.tick(self.call);self.assertEqual(len(self.calls),2)
    def test_stale_updates_and_recent_activity(self):
        self.enable()
        stale=self.msg("/tea",43,mid=2);stale["date"]=self.now-301
        self.bot.handle(stale,self.call)
        self.assertEqual(self.calls,[])
        self.now+=21600
        self.bot.handle(self.msg("работаем",43,mid=3),self.call)
        self.now+=240
        self.bot.handle(self.msg("ещё работаем",43,mid=4),self.call)
        self.now+=5160
        self.bot.tick(self.call)
        self.assertEqual(self.calls,[])
        self.now+=240
        self.bot.tick(self.call)
        self.assertEqual(len(self.calls),1)
    def test_warning_never_deletes_or_bans(self):
        self.enable()
        self.bot.handle(self.msg("https://t.me/+testInvite",43,mid=2),self.call)
        self.assertEqual(len(self.calls),1);self.assertEqual(self.calls[0][0],"sendMessage")
        self.now+=60
        self.bot.handle(self.msg("https://t.me/+testInvite2",44,mid=3),self.call)
        self.assertEqual(len(self.calls),1)
    def test_failed_send_reserved(self):
        self.enable()
        def fail(*args):raise OSError("network")
        with self.assertRaises(OSError):
            self.bot.handle(self.msg("/tea",43,mid=2),fail)
        restored=k.Kurilka(self.path,42,99,"bricklab_test_bot",lambda:self.now+60)
        restored.handle(self.msg("/tea",43,mid=2),self.call)
        self.assertEqual(self.calls,[])

if __name__=="__main__":unittest.main()
