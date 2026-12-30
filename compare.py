"""Compare the latency of two complete, matched runs. Python 3.10+, no dependencies."""

import argparse
import csv
import sys
from decimal import Decimal, InvalidOperation, localcontext
from fractions import Fraction
from pathlib import Path


FIELDS = ("case", "a_cycles", "a_mhz", "b_cycles", "b_mhz")


def schedule(m: int, write_bytes: int, ii: int, dual: bool = True) -> int:
    """Teaching case: K=128, N=32, INT8 weights, one 16-by-16 tile per slot."""
    if min(m, write_bytes, ii) < 1:
        raise ValueError("复用数、写入带宽和 II 必须为正整数")
    load = (256 + write_bytes - 1) // write_bytes
    work = m * ii
    return load + 15 * max(load, work) + work if dual else 16 * (load + work)


def read_positive(value: str, field: str, integer: bool = False) -> Fraction:
    try:
        number = Decimal(value.strip())
    except InvalidOperation:
        raise ValueError(f"{field} 缺失或格式错误") from None
    if not number.is_finite() or number <= 0:
        raise ValueError(f"{field} 必须为有限正数")
    if integer and number != number.to_integral_value():
        raise ValueError(f"{field} 必须为整数")
    return Fraction(number)


def fmt(x: Fraction) -> str:
    with localcontext() as context:
        context.prec = 14
        value = Decimal(x.numerator) / Decimal(x.denominator)
    if value and abs(value) < Decimal("0.0001"):
        return f"{value:.4E}"
    return f"{value:.4f}".rstrip("0").rstrip(".")


def compare(ca: int, fa: Fraction | None, cb: int, fb: Fraction | None) -> dict:
    """Inputs have the same scope. Time is in ns. Compare unrounded fractions."""
    if ca <= 0 or cb <= 0 or any(f is not None and f <= 0 for f in (fa, fb)):
        raise ValueError("拍数与已知频率须为正数")
    result = {"winner": None}
    if fa is not None:
        result["a_ns"] = Fraction(1000 * ca, fa)
        result["b_target"] = Fraction(cb, ca) * fa
    if fb is not None:
        result["b_ns"] = Fraction(1000 * cb, fb)
        result["a_target"] = Fraction(ca, cb) * fb
    if fa is None or fb is None:
        return result
    gap = result["a_ns"] - result["b_ns"]
    result["gap_ns"] = abs(gap)
    if not gap:
        result.update(winner="tie", budget=0, first_loss=1)
        return result
    label, clock = ("B", fb) if gap > 0 else ("A", fa)
    margin = abs(gap) * clock / 1000
    budget = margin.numerator // margin.denominator
    result.update(winner=label, budget=budget, first_loss=budget + 1,
                  tie_at_limit=(margin == budget))
    return result


def describe(name: str, ca: int, fa: Fraction | None, cb: int, fb: Fraction | None) -> str:
    r = compare(ca, fa, cb, fb)
    target = []
    for key in ("a", "b"):
        if key + "_target" in r:
            target.append(f"{key.upper()} 持平频率约 {fmt(r[key + '_target'])} MHz")
    if r["winner"] is None:
        return f"{name}　频率待补，暂不排名。{'，'.join(target) or '至少要有一侧频率才能反推另一侧。'}"
    timing = f"A {ca} 拍 / {fmt(r['a_ns'])} ns，B {cb} 拍 / {fmt(r['b_ns'])} ns"
    if r["winner"] == "tie":
        decision = "两者持平，任一方额外等待 1 拍即落后"
    else:
        limit = "持平" if r["tie_at_limit"] else "仍领先"
        limit_text = f"多等 {r['budget']} 拍{limit}，" if r["budget"] else ""
        decision = (f"{r['winner']} 快 {fmt(r['gap_ns'])} ns，"
                    f"{limit_text}多等 {r['first_loss']} 拍落后")
    return f"{name}　{timing}\n  {decision}。{'，'.join(target)}"


def read_rows(path: Path):
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source, strict=True)
        if tuple(reader.fieldnames or ()) != FIELDS:
            raise ValueError("CSV 首行应为 " + ",".join(FIELDS))
        count = 0
        for row in reader:
            count += 1
            try:
                if None in row or None in row.values() or not row["case"].strip():
                    raise ValueError("需要案例名和五列数据，未知频率留空")
                ca, cb = (int(read_positive(row[k], k, True)) for k in ("a_cycles", "b_cycles"))
                fa, fb = (read_positive(row[k], k) if row[k].strip() else None
                          for k in ("a_mhz", "b_mhz"))
                yield row["case"].strip(), ca, fa, cb, fb
            except ValueError as exc:
                raise ValueError(f"第 {reader.line_num} 行，{exc}") from exc
        if not count:
            raise ValueError("尚无实验行")


def demo():
    for m in (1, 4, 5, 8):
        for b_stalls in ((0, 5, 6) if m == 5 else (0,)):
            yield (f"M={m}，B 额外等待 {b_stalls} 拍", schedule(m, 16, 8), Fraction(500),
                   schedule(m, 8, 4) + b_stalls, Fraction(410))
    yield "M=5，B 频率待测", schedule(5, 16, 8), Fraction(500), schedule(5, 8, 4), None


def main() -> int:
    parser = argparse.ArgumentParser(description="临界点 · 同一任务下的 DCIM 时延与等待预算")
    parser.add_argument("csv", nargs="?", type=Path, help="UTF-8 CSV，省略时运行教学算例")
    args = parser.parse_args()
    try:
        if args.csv:
            rows = list(read_rows(args.csv))
            print(f"输入文件  {args.csv}")
        else:
            rows = list(demo())
            print("教学模型 · INT8 · 理想双缓冲 · 假设频率 · 无硅测或 RTL 数据")
            print("A 写口 16 B/拍、II 8、500 MHz    B 写口 8 B/拍、II 4、410 MHz")
        print("仅比较同任务、同精度、同起止事件的耗时。额外等待均为相对该行的净新增拍数。")
        for row in rows:
            print()
            print(describe(*row))
        return 0
    except (ValueError, OSError, csv.Error) as exc:
        print(f"无法复算。{exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
