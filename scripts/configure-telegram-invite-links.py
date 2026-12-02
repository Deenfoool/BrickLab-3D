#!/usr/bin/env python3
"""Explicit root-only setup for two attributable invite links; does not print tokens or links."""
import json
import os
import pathlib
import re
import runpy
import subprocess
import tempfile

CHAT_ID=-1005795239924
ROOT=pathlib.Path("/var/lib/bricklab-commerce-private")
DEST=ROOT/"telegram-invite-links.json"
DROP=pathlib.Path("/etc/systemd/system/bricklab-control.service.d/31-invite-links.conf")
def main():
    if os.geteuid()!=0:raise SystemExit("Run as root")
    if not ROOT.is_dir() or ROOT.is_symlink() or DEST.is_symlink():raise SystemExit("Private directory required")
    adapter=runpy.run_path(str(pathlib.Path(__file__).with_name("bricklab-control.py")))
    token,_=adapter["config"](pathlib.Path("/etc/bricklab-backup/telegram.json"))
    api=lambda method,payload:adapter["api"](token,method,payload,15)
    try:
        chat=api("getChat",{"chat_id":CHAT_ID})
        if chat.get("id")!=CHAT_ID or chat.get("username","").lower()!="br1icklab":raise SystemExit("Unexpected Telegram group")
        bot=api("getMe",{})
        member=api("getChatMember",{"chat_id":CHAT_ID,"user_id":bot["id"]})
        if member.get("status") not in ("administrator","creator") or (member.get("status")!="creator" and member.get("can_invite_users") is not True):
            raise SystemExit("Bot needs group administrator invite permission")
        if DEST.exists():
            data=json.loads(DEST.read_text())
            if data.get("chat_id")!=CHAT_ID or not all(re.fullmatch(r"https://t\.me/\+[A-Za-z0-9_-]{10,100}",data.get(k,"")) for k in ("group_button","group_qr")) or data["group_button"]==data["group_qr"]:raise SystemExit("Invalid existing config; inspect manually")
        else:
            data={"chat_id":CHAT_ID};created=[]
            try:
                for source,name in (("group_button","BrickLab web button v2"),("group_qr","BrickLab web QR v2")):
                    link=api("createChatInviteLink",{"chat_id":CHAT_ID,"name":name})["invite_link"]
                    if not re.fullmatch(r"https://t\.me/\+[A-Za-z0-9_-]{10,100}",link):raise ValueError("unexpected link")
                    created.append(link);data[source]=link
                fd,tmp=tempfile.mkstemp(prefix=".invite-",dir=ROOT)
                try:
                    with os.fdopen(fd,"w") as f:json.dump(data,f)
                    os.chown(tmp,0,1000);os.chmod(tmp,0o440);os.replace(tmp,DEST)
                finally:
                    if os.path.exists(tmp):os.unlink(tmp)
            except Exception:
                for link in created:
                    try:api("revokeChatInviteLink",{"chat_id":CHAT_ID,"invite_link":link})
                    except Exception:pass
                raise SystemExit("Invite creation failed; check Telegram permissions")
        DROP.parent.mkdir(mode=0o755,parents=True,exist_ok=True)
        if DROP.is_symlink():raise SystemExit("Unexpected symlink")
        DROP.write_text("[Service]\nLoadCredential=telegram-invite-links.json:"+str(DEST)+"\n")
        subprocess.run(["systemctl","daemon-reload"],check=True)
        print("Group invitation links configured. Restart bricklab-control.service after installing the updated bot.")
    except adapter["ApiError"] as exc:
        raise SystemExit("Telegram API failed: "+str(exc.code))
if __name__=="__main__":main()
