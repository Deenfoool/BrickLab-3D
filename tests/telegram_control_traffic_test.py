import datetime
import gzip
import importlib.util
import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch

path=pathlib.Path(__file__).resolve().parents[1]/"scripts/bricklab-control-snapshot.py"
spec=importlib.util.spec_from_file_location("traffic",path)
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

def line(path="/",status=200,ref="-",ua="Mozilla/5.0",stamp="01/Dec/2026:08:00:00 +0300",method="GET"):
    return f'192.0.2.42 - - [{stamp}] "{method} {path} HTTP/1.1" {status} 123 "{ref}" "{ua}"\n'

class Traffic(unittest.TestCase):
    def test_counts_only_known_pages_and_fixed_sources(self):
        result=m.traffic_report([
            line(ref="https://l.threads.com/?private=secret"),
            line("/championships/season-01?utm_source=tiktok"),
            line("/showcase?utm_source=chatgpt.com"),
            line("/?utm_source=private-secret"),
            line(ref="https://threads.com.evil.example/private"),
            line("/assets/editor.js"),
            line("/",ua="facebookexternalhit"),
            line("/",status=301),
            line("/",status=502),
            line("/api/health",status=502),
            line("/",stamp="24/Nov/2026:08:00:00 +0300"),
            line("/",method="POST"),
        ],datetime.datetime(2026,12,1,8,tzinfo=m.TRAFFIC_MSK))
        self.assertEqual(result["page_requests"],5)
        self.assertEqual(result["page_errors"],1)
        self.assertEqual(result["sources"],{"threads":1,"tiktok":1,"chatgpt":1,"direct_unknown":1,"other":1})
        self.assertEqual(result["routes"],{"home":3,"season":1,"showcase":1})
        raw=json.dumps(result)
        for secret in ("192.0.2.42","private","Mozilla","evil.example"):
            self.assertNotIn(secret,raw)
    def test_dedicated_log_preferred_and_gzip_read(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            stamp=datetime.datetime.now(m.TRAFFIC_MSK).strftime("%d/%b/%Y:%H:%M:%S %z")
            (root/"access.log").write_text(line(stamp=stamp)*5)
            self.assertEqual(m.traffic_snapshot(root)["scope"],"shared")
            (root/"bricklab-access.log").write_text(line(stamp=stamp))
            with gzip.open(root/"bricklab-access.log.1.gz","wt") as f:f.write(line(stamp=stamp))
            report=m.traffic_snapshot(root)
            self.assertEqual(report["scope"],"bricklab")
            self.assertTrue(report["available"])
            self.assertFalse(report["partial"])
            self.assertEqual(report["page_requests"],2)

if __name__=="__main__":
    unittest.main()
