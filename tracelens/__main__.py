"""Command line entry point for TraceLens."""
import argparse
import json
from pathlib import Path
import sys
from .core import analyze, local_time

BASE = Path(__file__).resolve().parent


def report(data):
    payload = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    # User-controlled strings must never be able to close the JSON script block.
    payload = payload.replace('<', r'\u003c').replace('>', r'\u003e').replace('&', r'\u0026')
    return (BASE / 'report.html').read_text(encoding='utf8').replace(
        '/*THEME*/', (BASE / 'theme.css').read_text(encoding='utf8')).replace(
        '/*SCRIPT*/', (BASE / 'view.js').read_text(encoding='utf8')).replace(
        '__PAYLOAD__', payload, 1)


def main(argv=None):
    ap = argparse.ArgumentParser(description='TraceLens | Nginx 访问日志离线分析')
    ap.add_argument('logs', nargs='+', help='日志路径，支持 .gz 和 -（标准输入）')
    ap.add_argument('-o', '--output', type=Path, default=Path('report.html'))
    ap.add_argument('--json', type=Path, help='同时导出聚合 JSON')
    ap.add_argument('--threshold', type=float, default=5, help='每分钟 5xx 百分比阈值，默认 5')
    ap.add_argument('--minimum', type=int, default=30, help='每分钟最少请求数，默认 30')
    ap.add_argument('--demo', action='store_true', help='标注为模拟数据')
    ap.add_argument('--fail-on-alert', action='store_true', help='检测到异常时返回 2')
    args = ap.parse_args(argv)
    if not 0 < args.threshold <= 100 or args.minimum < 1:
        ap.error('阈值应大于 0 且不超过 100，样本量至少为 1')
    paths = [Path(p).resolve() for p in args.logs] + [args.output.resolve()]
    if args.json:
        paths.append(args.json.resolve())
    if len(set(paths)) != len(paths) or any(p.parent == BASE for p in paths[len(args.logs):]):
        ap.error('请使用不同的输入和输出路径，输出文件放在 tracelens 包外')
    try:
        data = analyze(args.logs, args.threshold, args.minimum, args.demo)
        args.output.write_text(report(data), encoding='utf8')
        if args.json:
            args.json.write_text(json.dumps(data, ensure_ascii=False), encoding='utf8')
    except (OSError, ValueError, EOFError) as err:
        print(f'分析失败：{err}', file=sys.stderr)
        return 1
    print(f"{local_time(data['start'])} ~ {local_time(data['end'])} (UTC+8)")
    print(f"请求 {data['summary']['requests']} / 跳过 {data['skipped']} / "
          f"异常时段 {len(data['events'])} / {args.output}")
    return 2 if data['events'] and args.fail_on_alert else 0


if __name__ == '__main__':
    raise SystemExit(main())
