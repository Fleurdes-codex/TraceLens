"""Parse Nginx logs and aggregate without retaining complete requests."""
import gzip
import json
import math
import re
import sys
from collections import Counter, defaultdict
from contextlib import nullcontext
from datetime import datetime, timezone, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

ZONE = timezone(timedelta(hours=8))
MONTHS = dict(zip('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(), range(1, 13)))
COMBINED = re.compile(
    r'^\S+ \S+ .*?\[(\d{2})/([A-Za-z]{3})/(\d{4}):(\d\d:\d\d:\d\d) ([+-]\d{4})\] '
    r'"([A-Z]+) (\S+) HTTP/[\d.]+" (\d{3}) (\d+|-)'
    r'(?: "(?:[^"\\]|\\.)*" "(?:[^"\\]|\\.)*")?(?: rt=(\S+))?\s*$'
)
DYNAMIC = re.compile(r'^(?:\d+|[0-9a-fA-F]{12,}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$')
MAX_LINE = 65536


def route_key(uri):
    path = uri.split('?', 1)[0].split('#', 1)[0]
    if not path.startswith('/') or len(path) > 1024 or any(ord(c) < 33 for c in path):
        raise ValueError('invalid path')
    return '/'.join(':id' if DYNAMIC.fullmatch(part) else part for part in path.split('/'))


def milliseconds(value):
    if value is None or value in ('', '-'):
        return None
    if not re.fullmatch(r'\d{1,10}(?:\.\d{1,9})?', str(value)):
        raise ValueError('invalid duration')
    return int((Decimal(str(value)) * 1000).to_integral_value(rounding=ROUND_HALF_UP))


def parse(line):
    if line.startswith('{'):
        row = json.loads(line)
        if not isinstance(row, dict):
            raise ValueError('invalid object')
        stamp = datetime.fromisoformat(row['time_iso8601'].replace('Z', '+00:00'))
        if stamp.tzinfo is None:
            raise ValueError('timezone required')
        method, uri, status = row['request_method'], row['request_uri'], row['status']
        duration = row.get('request_time')
    else:
        match = COMBINED.fullmatch(line)
        if not match:
            raise ValueError('unsupported format')
        day, month, year, clock, offset, method, uri, status, _, duration = match.groups()
        stamp = datetime.strptime(f'{year}-{MONTHS[month]:02}-{day} {clock} {offset}',
                                  '%Y-%m-%d %H:%M:%S %z')
    if not re.fullmatch('[A-Z]{1,16}', method) or not re.fullmatch('[1-5][0-9]{2}', str(status)):
        raise ValueError('invalid method or status')
    key = route_key(uri)
    key.encode('utf8')
    return int(stamp.timestamp() // 60), method, key, int(status), milliseconds(duration)


def percentile(hist, fraction=.95):
    if not hist:
        return None
    target = math.ceil(sum(hist.values()) * fraction)
    for latency, count in sorted(hist.items()):
        target -= count
        if target <= 0:
            return latency


def local_time(minute):
    return datetime.fromtimestamp(minute * 60, ZONE).strftime('%Y-%m-%d %H:%M')


def incidents(minutes, threshold, min_samples):
    """Merge only adjacent minutes whose own 5xx rates cross the threshold."""
    events = []
    for t, (count, errors) in sorted(minutes.items()):
        if count < min_samples or 100 * errors < count * threshold:
            continue
        if not events or events[-1]['end'] != t:
            events.append(dict(start=t, end=t+1, requests=0, errors=0, peak=0))
        event = events[-1]
        event['end'] = t + 1  # exclusive
        event['requests'] += count
        event['errors'] += errors
        event['peak'] = max(event['peak'], round(100*errors/count, 3))
    return events


def lines(stream):
    while True:
        raw = stream.readline(MAX_LINE + 1)
        if not raw:
            return
        if len(raw) > MAX_LINE:
            while raw and not raw.endswith(b'\n'):
                raw = stream.readline(MAX_LINE + 1)
            yield None
        else:
            yield raw


def analyze(paths, threshold=5.0, min_samples=30, demo=False):
    groups = defaultdict(Counter)
    minutes = defaultdict(lambda: [0, 0])
    all_times = Counter()
    skipped = 0
    for path in paths:
        source = nullcontext(sys.stdin.buffer) if str(path) == '-' else (
            gzip.open(path, 'rb') if str(path).endswith('.gz') else open(path, 'rb'))
        with source as stream:
            for raw in lines(stream):
                try:
                    if raw is None:
                        raise ValueError('oversized line')
                    t, method, route, status, ms = parse(raw.decode('utf-8').strip())
                except (ValueError, KeyError, AttributeError, TypeError, OverflowError,
                        InvalidOperation, RecursionError, OSError):
                    skipped += 1
                    continue
                groups[t, method, route, status][ms] += 1
                minutes[t][0] += 1
                minutes[t][1] += int(status >= 500)
                if ms is not None:
                    all_times[ms] += 1
    if not minutes:
        raise ValueError('没有可解析的请求，请检查格式与编码。')
    routes = sorted({(m, r) for _, m, r, _ in groups})
    ids = {r: i for i, r in enumerate(routes)}
    buckets = []
    for (t, m, r, code), hist in sorted(groups.items()):
        missing = hist.pop(None, 0)
        buckets.append([t, ids[m, r], code, missing + sum(hist.values()),
                        [x for pair in sorted(hist.items()) for x in pair]])
    events = incidents(minutes, threshold, min_samples)
    return dict(version=1, demo=demo, start=min(minutes), end=max(minutes)+1,
                threshold=threshold, minimum=min_samples, skipped=skipped,
                summary=dict(requests=sum(x[0] for x in minutes.values()),
                             errors=sum(x[1] for x in minutes.values()),
                             timed=sum(all_times.values()), p95=percentile(all_times)),
                events=events, routes=routes, buckets=buckets)
