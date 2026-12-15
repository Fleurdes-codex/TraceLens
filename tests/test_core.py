from collections import Counter
from pathlib import Path
import contextlib
import gzip
import io
import json
import subprocess
import sys
import tempfile
import unittest
from tracelens.core import analyze, incidents, local_time, milliseconds, parse, percentile, route_key
from tracelens.__main__ import main, report

BASE = Path(__file__).resolve().parents[1]
LINE = '192.0.2.1 - - [10/Dec/2026:06:32:00 +0000] "GET /course/42?name=secret HTTP/1.1" 502 1024 "-" "Browser"'
JSON_ROW = json.dumps(dict(time_iso8601='2026-12-10T14:32:54+08:00', request_method='GET',
                            request_uri='/course/9', status='200', request_time=.135))


class TestRules(unittest.TestCase):
    def test_standard_missing_time(self):
        t, method, uri, status, ms = parse(LINE)
        self.assertEqual((local_time(t), method, uri, status, ms),
                         ('2026-12-10 14:32', 'GET', '/course/:id', 502, None))

    def test_json_timezone(self):
        self.assertEqual(parse(JSON_ROW)[0], parse(LINE)[0])
        self.assertEqual(parse(JSON_ROW)[-1], 135)

    def test_route(self):
        self.assertEqual(route_key('/api/42/abcdef123456/739c3d91-b624-4c67-9816-2c6145db20ab?x=1'),
                         '/api/:id/:id/:id')
        self.assertEqual(route_key('/api/v2/list'), '/api/v2/list')

    def test_rounding(self):
        self.assertEqual(milliseconds('0.0005'), 1)
        self.assertEqual(parse(LINE+' rt=1.022')[-1], 1022)
        for bad in ('NaN', '-1', 'inf', '1,2'):
            with self.assertRaises(ValueError):
                milliseconds(bad)

    def test_nearest_rank(self):
        self.assertIsNone(percentile({}))
        self.assertEqual(percentile(Counter({200: 19, 500: 1})), 200)
        self.assertEqual(percentile(Counter({200: 18, 500: 2})), 500)

    def test_merge_gaps_and_boundary(self):
        self.assertEqual(incidents({2:[40,2], 1:[40,4], 4:[40,2], 5:[1,1], 6:[40,1]},5,30),
                         [dict(start=1,end=3,requests=80,errors=6,peak=10),
                          dict(start=4,end=5,requests=40,errors=2,peak=5)])

    def test_reject_bad_status(self):
        with self.assertRaises(ValueError):
            parse(LINE.replace('502', '600'))


class TestPipeline(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.log = Path(tmp.name)/'access.log'
        self.log.write_text(LINE+'\n', encoding='utf8')

    def test_multifile(self):
        gz = self.log.with_suffix('.gz')
        gz.write_bytes(gzip.compress((JSON_ROW+'\n').encode()))
        d = analyze([gz, self.log])
        self.assertEqual(d['summary'],dict(requests=2,errors=1,timed=1,p95=135))
        self.assertEqual(len(d['routes']),1)
        self.assertNotIn('secret', report(d))
        self.assertNotIn('192.0.2.1', report(d))

    def test_skip_malformed(self):
        with self.log.open('ab') as stream:
            stream.write(b'x'*68000+b'\n\xff\n{}\nnot a log\n')
        self.assertEqual(analyze([self.log])['skipped'],4)

    def test_html_data(self):
        self.log.write_text(JSON_ROW.replace('/course/9','/</script><em>abc</em>'))
        page=report(analyze([self.log]))
        self.assertEqual(page.count('</script>'),2)
        self.assertNotIn('<em>abc</em>',page)

    def test_empty(self):
        self.log.write_text('broken')
        with self.assertRaises(ValueError):
            analyze([self.log])

    def test_exit_code(self):
        out = self.log.with_suffix('.html')
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(main([str(self.log), '-o', str(out), '--fail-on-alert','--minimum','1']),2)
        self.assertIn('TraceLens',out.read_text(encoding='utf8'))

    def test_stdin(self):
        out=self.log.with_suffix('.html')
        run=subprocess.run([sys.executable,'-m','tracelens','-','-o',str(out)],cwd=BASE,
                           input=LINE.encode(),capture_output=True)
        self.assertEqual(run.returncode,0)
        self.assertTrue(out.is_file())

    def test_demo(self):
        d=analyze([BASE/'examples'/'demo.log.gz'])
        self.assertEqual(d['summary'],dict(requests=15752,errors=435,timed=15752,p95=403))
        self.assertEqual(len(d['events']),1)
        e=d['events'][0]
        self.assertEqual((local_time(e['start']),e['end']-e['start'],e['errors']),
                         ('2026-12-10 14:32',7,391))
        self.assertEqual(sum(n for t,i,c,n,h in d['buckets'] if e['start']<=t<e['end']
                             and c>=500 and d['routes'][i]==('POST','/api/enroll')),290)
