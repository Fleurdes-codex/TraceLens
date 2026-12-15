"""Generate a deterministic fictional course registration incident."""
from datetime import datetime, timedelta
from pathlib import Path
from random import Random
from math import sin
from tracelens.__main__ import main

ROOT = Path(__file__).resolve().parent
DEMO = ROOT / 'examples' / 'demo.log.gz'
ROUTES = [
    ('POST', '/api/enroll', 18, 154), ('GET', '/api/courses', 26, 69),
    ('GET', '/api/courses/{}', 13, 88), ('POST', '/api/login', 9, 119),
    ('GET', '/api/schedule', 12, 123), ('GET', '/api/profile', 7, 73),
    ('GET', '/assets/app.js', 6, 12), ('GET', '/api/notices', 5, 51),
    ('GET', '/api/grades', 4, 139)]
TRAFFIC = [162,183,172,218,204,196,235,254,208,221,201,181,198,216,263,240,
           279,304,286,258,218,251,216,208,233,265,294,273,320,361,318,369,
           402,457,422,486,437,400,369,325,284,297,272,287,305,269,223,237,
           208,197,223,245,238,211,218,197,170,201,186,181]


def generate(path):
    import gzip
    rng = Random(2026)
    with gzip.open(path, 'wt', encoding='utf-8') as f:
        for minute, n in enumerate(TRAFFIC):
            severity = [0, .32, .58, .51, .76, .69, .42, .26, 0][minute-31] if 31 <= minute <= 39 else 0
            for j in range(n):
                method, route, _, median = rng.choices(ROUTES, [x[2] for x in ROUTES])[0]
                stamp = datetime(2026, 12, 10, 14, minute, j*60//n)
                affected = {'/api/enroll':1, '/api/schedule':.36, '/api/courses':.094}.get(route, 0)
                failed = rng.random() < .003 + severity * affected
                ms = max(1, int(rng.lognormvariate(0, .54) * median * (1+sin(minute/4)*.13+severity*affected*5)))
                status = 200
                if failed:
                    status = rng.choice([502, 502, 503, 504])
                    ms += rng.randint(500, 1800)
                elif rng.random() < .047:
                    status = rng.choice([400, 401, 404, 429])
                elif rng.random() < .069:
                    status = rng.choice([302, 304])
                uri = route.format(rng.randint(10, 1000))
                f.write(f'192.0.2.{rng.randrange(1,255)} - - [{stamp:%d}/Dec/{stamp:%Y:%H:%M:%S} +0800] '
                        f'"{method} {uri} HTTP/1.1" {status} 1024 "-" "Demo/1.0" rt={ms/1000:.3f}\n')


if __name__ == '__main__':
    generate(DEMO)
    raise SystemExit(main([str(DEMO), '--demo', '-o', str(ROOT/'TraceLens.html'),
                           '--json', str(ROOT/'examples'/'summary.json')]))
