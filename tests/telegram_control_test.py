import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

path = pathlib.Path(__file__).resolve().parents[1] / "scripts/bricklab-control.py"
spec = importlib.util.spec_from_file_location("control", path)
control = importlib.util.module_from_spec(spec)
spec.loader.exec_module(control)

original_snapshot = control.snapshot

def msg(uid=42, typ="private", chat=42):
    return {"chat": {"type": typ, "id": chat}, "from": {"id": uid}, "text": "/menu", "message_id": 1}

class Control(unittest.TestCase):
    def setUp(self):
        # Never read live VPS snapshots or credentials in unit tests.
        for name, value in (("snapshot", {}), ("issue_token", None), ("preferences", {}), ("actions_enabled", False)):
            p = patch.object(control, name, return_value=value)
            p.start()
            self.addCleanup(p.stop)

    def test_invite_group_join_is_exact_and_new(self):
        conf={"chat_id":-1005795239924,"group_button":"https://t.me/+button123456","group_qr":"https://t.me/+qr123456789"}
        m={"chat":{"id":conf["chat_id"]},"old_chat_member":{"status":"left"},"new_chat_member":{"status":"member","user":{"id":77,"is_bot":False}},"invite_link":{"creator":{"id":99},"invite_link":conf["group_qr"]}}
        event={"chat_member":m}
        self.assertEqual(control.invite_group_source(event,conf,99),(77,"group_qr"))
        self.assertIsNone(control.invite_group_source(event,conf,98))
        m["old_chat_member"]["status"]="member"
        self.assertIsNone(control.invite_group_source(event,conf,99))
        m["old_chat_member"]["status"]="left";m["chat"]["id"]=-42
        self.assertIsNone(control.invite_group_source(event,conf,99))
        m["chat"]["id"]=conf["chat_id"];m["invite_link"]["invite_link"]="https://t.me/+other12345"
        self.assertIsNone(control.invite_group_source(event,conf,99))

    def test_support_owner_only(self):
        cid="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        with patch.object(control,"signed_hub",return_value={"ok":True}) as bridge:
            m=msg(43,"private",43);m["text"]="/reply "+cid+" test"
            control.handle({"message":m},42,lambda *a:None)
            bridge.assert_not_called()
            m=msg();m["text"]="/reply "+cid+" test"
            control.handle({"message":m},42,lambda *a:None)
            bridge.assert_called_once_with(42,"support-owner",{"action":"admin_reply","id":cid,"body":"test","requestId":"1"})

    def test_owner_only(self):
        for m in (msg(43), msg(42, "group"), msg(42, chat=43)):
            calls = []
            control.handle({"message": m}, 42, lambda *args: calls.append(args))
            self.assertEqual(calls, [])
        calls = []
        control.handle({"message": msg()}, 42, lambda *args: calls.append(args))
        self.assertEqual(calls[0][0], "sendMessage")
        self.assertTrue(calls[0][1]["protect_content"])

    def test_topic_discovery_owner_only_and_private_reply(self):
        forum=msg(42,"supergroup",-1001234567890)
        forum.update(text="/topicid",is_topic_message=True,message_thread_id=9)
        calls=[]
        control.handle({"message":forum},42,lambda *args:calls.append(args))
        self.assertEqual(calls[0][1]["chat_id"],42)
        self.assertIn("message_thread_id: 9",calls[0][1]["text"])
        for sender,text in [(43,"/topicid"),(42,"/status"),(42,"/menu")]:
            calls.clear()
            forum.update(text=text,**{"from":{"id":sender}})
            control.handle({"message":forum},42,lambda *args:calls.append(args))
            self.assertEqual(calls,[])

    def test_callback_allowlist_and_owner(self):
        for uid, data in ((43, "cc:vps"), (42, "cc:restart"), (42, "cc:../etc")):
            calls = []
            control.handle({"callback_query": {"id":"x","from":{"id":uid},"message":msg(),"data":data}},
                           42, lambda *args: calls.append(args))
            self.assertEqual(calls, [])
        calls = []
        control.handle({"callback_query":{"id":"x","from":{"id":42},"message":msg(),"data":"cc:vps"}},
                       42, lambda *args: calls.append(args))
        self.assertEqual([c[0] for c in calls], ["answerCallbackQuery","editMessageText"])

    def test_group_config_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d)/"conf"
            p.write_text('{"token":"123:abcdefghijklmnopqrstuvwxyz","chat_id":"-42"}')
            with self.assertRaises(ValueError):
                control.config(p)

    @patch.object(control, "actions_enabled", return_value=False)
    def test_stale_snapshot(self, _enabled):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d)/"snapshot"
            p.write_text('{"timestamp":1}')
            with patch.object(control,"SNAPSHOT",p):
                # Test the original reader, rather than the setUp mock.
                self.assertEqual(original_snapshot(),{})
        for page in control.PAGES:
            with patch.object(control,"github_status",return_value={}):
                result=control.render(page,{})
            self.assertIn("устарел",result["text"])
            self.assertLess(len(result["text"]),4096)
            for row in result["reply_markup"]["inline_keyboard"]:
                for button in row:
                    if "callback_data" in button:
                        self.assertTrue(button["callback_data"].startswith("pref:") or button["callback_data"][3:] in control.PAGES)
                    else:
                        self.assertTrue(button["url"].startswith("https://"))

    @patch.object(control, "actions_enabled", return_value=True)
    @patch.object(control, "broker", return_value="ok")
    def test_confirmation_one_use(self, execute, _enabled):
        control.PENDING.clear()
        calls = []
        def click(data, uid=42, mid=1):
            m = msg()
            m["message_id"] = mid
            control.handle({"callback_query":{"id":"x","from":{"id":uid},"message":m,"data":data}}, 42,
                           lambda *args: calls.append(args))
        click("act:restart", uid=43)
        self.assertFalse(control.PENDING)
        click("act:restart")
        nonce = next(iter(control.PENDING))
        click("yes:"+nonce, mid=2)
        execute.assert_not_called()
        click("yes:"+nonce)
        click("yes:"+nonce)
        execute.assert_called_once_with("restart",nonce)

    @patch.object(control, "actions_enabled", return_value=True)
    @patch.object(control, "broker")
    def test_expired_and_cancel(self, execute, _enabled):
        control.PENDING.clear()
        def click(data):
            control.handle({"callback_query":{"id":"x","from":{"id":42},"message":msg(),"data":data}},42,lambda *a:None)
        click("act:backup")
        nonce = next(iter(control.PENDING))
        control.PENDING[nonce] = ("backup",1,0)
        click("yes:"+nonce)
        click("act:backup")
        nonce = next(iter(control.PENDING))
        click("no:"+nonce)
        click("yes:"+nonce)
        execute.assert_not_called()

if __name__ == "__main__":
    unittest.main()
